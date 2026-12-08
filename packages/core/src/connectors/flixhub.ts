/**
 * FlixHub-style Laravel streaming sites (flixhub.net):
 *   /movies?category=X&page=N , /tv-shows?page=N → cards /watch/movie/<slug> , /watch/series/<slug>
 *   /stream/movie/<slug>   (Matroska)       ; series pages list /stream/... episode links
 * Posters are TMDB urls already, so no lookup is needed.
 */
import { getText, pool } from '../http';
import { anchors, firstImg, mediaUrls, stripTags } from '../html';
import { categorize, parseName } from '../parse';
import type { Episode, MediaFile, RawItem } from '../types';
import { fileFormat, type Connector } from './base';

const WATCH = /\/watch\/(movie|series|tv)\/([^/?#]+)/i;

export function parseFlixCards(html: string, base: string): { ref: string; slug: string; type: 'movie' | 'series'; title: string; poster?: string; year?: number }[] {
  const out = new Map<string, { ref: string; slug: string; type: 'movie' | 'series'; title: string; poster?: string; year?: number }>();
  for (const a of anchors(html, base)) {
    const m = a.href.match(WATCH);
    if (!m) continue;
    const img = firstImg(a.inner, base);
    const title = (img.alt || a.text.replace(/\b(FHD|HD|4K|CAM)\b/g, '')).trim();
    const prev = out.get(a.href);
    if (!title && !prev) continue;
    out.set(a.href, {
      ref: a.href,
      slug: m[2],
      type: m[1].toLowerCase() === 'movie' ? 'movie' : 'series',
      title: prev?.title || title,
      poster: prev?.poster ?? img.src,
      year: prev?.year ?? (Number(a.text.match(/\b(19|20)\d{2}\b/)?.[0]) || undefined),
    });
  }
  return [...out.values()].filter((c) => c.title);
}

export const flixhub: Connector = {
  kind: 'flixhub',
  async *scan(ctx, server, opts = {}) {
    const max = opts.maxItems ?? 50000;
    const root = new URL('/', server.url).toString();
    const home = await getText(ctx, root);
    const sections = new Map<string, string>([
      [new URL('/tv-shows', root).toString(), 'TV Series'],
      [new URL('/movies', root).toString(), 'Movies'],
    ]);
    for (const a of anchors(home.text, root)) {
      if (/\/(movies|tv-shows|kidztime)(\?category=[^#]*)?$/i.test(a.href) && a.text.length < 40) {
        if (!sections.has(a.href)) sections.set(a.href, a.text);
      }
    }
    const seen = new Set<string>();
    let movieCount = 0;
    const movieSoftCap = max < 20000 ? Math.ceil(max * 0.6) : max;
    const toRawItems = (cards: ReturnType<typeof parseFlixCards>, label: string, allowMoviesOverCap: boolean): RawItem[] => {
      const batch: RawItem[] = [];
      for (const c of cards) {
        if (seen.has(c.ref) || seen.size >= max) continue;
        if (c.type === 'movie' && !allowMoviesOverCap && movieCount >= movieSoftCap) continue;
        seen.add(c.ref);
        if (c.type === 'movie') movieCount++;
        const p = parseName(c.title);
        batch.push({
          serverId: server.id,
          ref: c.ref,
          title: p.title || c.title,
          year: c.year ?? p.year,
          type: c.type,
          categories: categorize(label, /kidz/i.test(label) ? 'kids animation' : ''),
          poster: c.poster,
          quality: p.quality,
        });
      }
      return batch;
    };

    yield* toRawItems(parseFlixCards(home.text, root), 'Trending', true);

    // Order sections so /tv-shows sections alternate with /movies sections and yield progressively page-by-page
    const allSecs = [...sections.entries()];
    const tvSecs = allSecs.filter(([h]) => /\/tv-shows/i.test(h));
    const mvSecs = allSecs.filter(([h]) => !/\/tv-shows/i.test(h));
    const ordered: [string, string][] = [];
    for (let idx = 0; idx < Math.max(tvSecs.length, mvSecs.length); idx++) {
      if (tvSecs[idx]) ordered.push(tvSecs[idx]);
      if (mvSecs[idx]) ordered.push(mvSecs[idx]);
    }

    let remainingTvSecs = tvSecs.length;
    for (const [href, label] of ordered) {
      if (seen.size >= max || opts.signal?.aborted) break;
      const isTv = /\/tv-shows/i.test(href);
      if (isTv) remainingTvSecs--;
      const maxPages = max < 20000 ? (isTv ? 60 : 80) : 500;
      for (let page = 1; page <= maxPages && seen.size < max; page++) {
        if (opts.signal?.aborted) return;
        if (!isTv && movieCount >= movieSoftCap && remainingTvSecs > 0) break;
        try {
          const r = await getText(ctx, href + (href.includes('?') ? '&' : '?') + 'page=' + page);
          // Note: FlixHub's /tv-shows page sidebar also lists a few trending /watch/movie/ links; keep /tv-shows focused on series
          const cards = parseFlixCards(r.text, root).filter((c) => (isTv ? c.type === 'series' : true));
          const fresh = toRawItems(cards, label, remainingTvSecs === 0);
          if (!fresh.length) break;
          yield* fresh;
        } catch {
          break;
        }
      }
    }
  },

  async resolve(ctx, server, item) {
    const m = item.ref.match(WATCH);
    if (item.type === 'movie' && m) {
      const url = new URL(`/stream/movie/${m[2]}`, server.url).toString();
      return { files: [{ url, name: item.title, format: 'file' }] };
    }
    const page = await getText(ctx, item.ref);
    const base = page.url || item.ref;
    const overview = stripTags(page.text.match(/<p[^>]*class="[^"]*(overview|desc|plot)[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[2] ?? '') || undefined;
    const streamLinks = new Set<string>();
    for (const s of page.text.match(/["'](\/stream\/[^"']+)["']/g) ?? []) streamLinks.add(new URL(s.slice(1, -1), base).toString());
    for (const u of mediaUrls(page.text)) streamLinks.add(u);
    const epPages = anchors(page.text, base).filter((a) => /episode|season|\/watch\/(series|tv)\/[^/]+\/.+/i.test(a.href)).slice(0, 400);
    const episodes: Episode[] = [];
    const files: MediaFile[] = [];
    if (streamLinks.size) {
      [...streamLinks].forEach((u, i) => {
        const p = parseName(decodeURIComponent(u));
        episodes.push({ season: p.season ?? 1, episode: p.episode ?? i + 1, title: p.title || `Episode ${i + 1}`, files: [{ url: u, name: u, format: fileFormat(u) }] });
      });
    } else {
      await pool(epPages, 4, async (a) => {
        const r = await getText(ctx, a.href);
        const s = r.text.match(/["'](\/stream\/[^"']+)["']/)?.[1];
        const url = s ? new URL(s, base).toString() : mediaUrls(r.text)[0];
        const p = parseName(a.text || a.href);
        episodes.push({ season: p.season ?? 1, episode: p.episode ?? episodes.length + 1, title: a.text || 'Episode', files: [{ url: url ?? a.href, name: a.text, format: url ? fileFormat(url) : 'web' }] });
      });
    }
    episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
    if (!episodes.length) files.push({ url: item.ref, name: 'Play on website', format: 'web' });
    return { files, episodes: episodes.length ? episodes : undefined, overview };
  },
};
