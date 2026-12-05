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
      [new URL('/movies', root).toString(), 'Movies'],
      [new URL('/tv-shows', root).toString(), 'TV Series'],
    ]);
    for (const a of anchors(home.text, root)) {
      if (/\/(movies|tv-shows|kidztime)(\?category=[^#]*)?$/i.test(a.href) && a.text.length < 40) sections.set(a.href, a.text);
    }
    const seen = new Set<string>();
    const items: RawItem[] = [];
    const push = (cards: ReturnType<typeof parseFlixCards>, label: string) => {
      let fresh = 0;
      for (const c of cards) {
        if (seen.has(c.ref) || seen.size >= max) continue;
        seen.add(c.ref);
        fresh++;
        const p = parseName(c.title);
        items.push({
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
      return fresh;
    };
    push(parseFlixCards(home.text, root), 'Trending');
    yield* items.splice(0);
    await pool(
      [...sections.entries()],
      2,
      async ([href, label]) => {
        for (let page = 1; page <= 500 && seen.size < max; page++) {
          if (opts.signal?.aborted) return;
          const r = await getText(ctx, href + (href.includes('?') ? '&' : '?') + 'page=' + page);
          if (!push(parseFlixCards(r.text, root), label)) break;
        }
      },
      opts.signal,
    );
    yield* items;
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
