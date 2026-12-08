/**
 * PHP movie CMS family used by many BDIX servers (CinePlex cineplexbd.net, BAS PLAY 10.20.30.40, ...):
 *   category.php?category=X | tcategory.php / tv.php?category=X   → cards linking to view.php?id=N
 *   load_more_movies.php?offset=N                                 → newest cards (CinePlex)
 *   view.php?id=N → player.php?id=N → media URL
 * CinePlex streams through nginx-vod: ".../file.mp4/index.vtt" ⇒ ".../file.mp4/index.m3u8".
 */
import { getText, pool, type Ctx } from '../http';
import { anchors, firstImg, mediaUrls, stripTags } from '../html';
import { categorize, parseName } from '../parse';
import type { Episode, MediaFile, RawItem, ServerEntry } from '../types';
import { fileFormat, type Connector, type Resolved } from './base';

const DETAIL = /\b(view|tview|details?|movie|series|show|watch)\.php\?(?:[^"'#]*&)?(?:series_)?id=\d+/i;
const CATEGORY = /\b(category|tcategory|tv|tvs|movies|series)\.php(\?category=[^"'#]*)?$/i;

export interface Card {
  ref: string;
  title: string;
  year?: number;
  poster?: string;
  hits?: number;
  addedAt?: number;
}

export function relativeTime(text: string, now = Date.now()): number | undefined {
  const m = text.match(/(\d+)\s*(min(?:ute)?|hour|day|week|month|year)s?\s*ago/i);
  if (m) {
    const n = +m[1];
    const unit = m[2].toLowerCase();
    const ms = unit.startsWith('min') ? 6e4 : unit === 'hour' ? 36e5 : unit === 'day' ? 864e5 : unit === 'week' ? 6048e5 : unit === 'month' ? 2592e6 : 31536e6;
    return now - n * ms;
  }
  if (/\b(just now|today)\b/i.test(text)) return now;
  if (/\byesterday\b/i.test(text)) return now - 864e5;
  return undefined;
}

export function parseCards(html: string, base: string, now = Date.now()): Card[] {
  const out = new Map<string, Card>();
  for (const a of anchors(html, base)) {
    if (!DETAIL.test(a.href)) continue;
    const u = new URL(a.href);
    u.searchParams.delete('h');
    const ref = u.toString();
    const img = firstImg(a.inner, base);
    const text = a.text;
    const title = (img.alt || text.replace(/\b(19|20)\d{2}\b.*$/, '').replace(/^\s*#?\d+\s+/, '')).trim();
    if (!title || title.length > 200) continue;
    const prev = out.get(ref);
    const year = Number(text.match(/\b(19|20)\d{2}\b/)?.[0]) || undefined;
    const hits = Number(text.match(/([\d,.]+)\s*(K)?\s*(hits|views)/i)?.[1]?.replace(/,/g, '')) || undefined;
    const card: Card = {
      ref,
      title: prev?.title || title,
      year: prev?.year ?? year,
      poster: prev?.poster ?? img.src,
      hits: prev?.hits ?? hits,
      addedAt: prev?.addedAt ?? relativeTime(text, now),
    };
    out.set(ref, card);
  }
  return [...out.values()];
}

function toItem(server: ServerEntry, c: Card, category: string, series: boolean): RawItem {
  const p = parseName(c.title);
  return {
    serverId: server.id,
    ref: c.ref,
    title: p.title || c.title,
    year: c.year ?? p.year,
    type: series || p.isSeries ? 'series' : 'movie',
    categories: categorize(category, c.title),
    poster: c.poster,
    hits: c.hits,
    addedAt: c.addedAt,
    quality: p.quality,
    tags: p.tags,
  };
}

export const cms: Connector = {
  kind: 'cms',
  async *scan(ctx, server, opts = {}) {
    const max = opts.maxItems ?? 50000;
    const seen = new Set<string>();
    const home = await getText(ctx, server.url);
    const homeBase = home.url || server.url;

    const emit = function* (cards: Card[], cat: string, series: boolean) {
      for (const c of cards) {
        if (seen.has(c.ref) || seen.size >= max) continue;
        seen.add(c.ref);
        yield toItem(server, c, cat, series);
      }
    };

    // 1) newest first: home page + load_more endpoint (CinePlex)
    // Reserve 45% of maxItems for TV Series categories so capped Android TV scans never starve out Series
    const loadMoreCap = max < 20000 ? Math.ceil(max * 0.55) : 20000;
    yield* emit(parseCards(home.text, homeBase), '', false);
    if (/load_more_movies\.php/.test(home.text)) {
      for (let offset = 0; offset < 20000 && seen.size < loadMoreCap; offset += 24) {
        if (opts.signal?.aborted) return;
        let cards: Card[] = [];
        try {
          const r = await getText(ctx, new URL(`load_more_movies.php?offset=${offset}`, homeBase).toString());
          cards = parseCards(r.text, homeBase);
        } catch {
          break;
        }
        const before = seen.size;
        yield* emit(cards, '', false);
        if (!cards.length || seen.size === before) break;
      }
    }

    // 2) every category, paginated — crawl TV/Web Series categories FIRST so Series appear immediately!
    const cats = new Map<string, string>();
    for (const a of anchors(home.text, homeBase)) {
      if (new URL(a.href).origin !== new URL(homeBase).origin) continue;
      if (CATEGORY.test(a.href) && a.text && a.text.length < 60) cats.set(a.href, a.text);
    }
    const isSeriesCat = ([href, label]: [string, string]) => /tcategory|tv|series|show|drama/i.test(href + ' ' + label);
    const catList = [...cats.entries()].sort((a, b) => Number(isSeriesCat(b)) - Number(isSeriesCat(a)));
    const pending: RawItem[] = [];
    let done = 0;
    await pool(
      catList,
      opts.concurrency ?? 3,
      async ([href, label]) => {
        const series = isSeriesCat([href, label]);
        for (let page = 1; page <= 300; page++) {
          if (opts.signal?.aborted || seen.size >= max) return;
          const url = page === 1 ? href : href + (href.includes('?') ? '&' : '?') + 'page=' + page;
          const r = await getText(ctx, url);
          const cards = parseCards(r.text, homeBase);
          let fresh = 0;
          for (const c of cards) {
            if (seen.has(c.ref) || seen.size >= max) continue;
            seen.add(c.ref);
            fresh++;
            pending.push(toItem(server, c, label, series));
          }
          if (!fresh) break;
        }
        opts.onProgress?.({ server: server.name, done: ++done, queued: catList.length - done, items: seen.size });
      },
      opts.signal,
    );
    yield* pending;
  },

  async resolve(ctx, server, item): Promise<Resolved> {
    const view = await getText(ctx, item.ref);
    const base = view.url || item.ref;
    const seenP = new Set<string>();
    const players = anchors(view.text, base)
      .map((a) => ({ ...a, href: a.href.split('#')[0] }))
      .filter((a) => /player\.php|play\.php|watch|stream/i.test(a.href) && new URL(a.href).origin === new URL(base).origin)
      .filter((a) => a.href !== base.split('#')[0] && !seenP.has(a.href) && (seenP.add(a.href), true))
      .slice(0, 400);
    // CinePlex: watch.php?id=N&season=S&ep=E
    const epOf = (href: string) => {
      const q = new URL(href).searchParams;
      const ep = Number(q.get('ep') ?? q.get('episode'));
      return ep ? { season: Number(q.get('season')) || 1, episode: ep } : null;
    };
    const isSeries = item.type === 'series' || players.filter((a) => epOf(a.href)).length > 1;
    const overview = stripTags(view.text.match(/<p[^>]*class="[^"]*(overview|desc|plot|story)[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[2] ?? '') || undefined;
    const poster = firstImg(view.text.match(/<img[^>]+(poster|cover)[^>]*>/i)?.[0] ?? '', base).src;

    const collect = (text: string, at: string = base): MediaFile[] =>
      mediaUrls(text, at)
        .flatMap((u) => (/\/(index|master)\.vtt/i.test(u) ? [u.replace(/\/index\.vtt.*$/i, '/index.m3u8'), u.replace(/\/index\.vtt.*$/i, '')] : [u]))
        .filter((u) => !/\.vtt$/i.test(u))
        .map((u) => {
          const parts = u.split('?')[0].split('/').filter(Boolean);
          let name = parts.pop() ?? item.title;
          if (/^(index|master)\.(m3u8|mpd)$/i.test(name)) name = (parts.pop() ?? item.title) + ' (stream)';
          return { url: u, name: decodeURIComponent(name), format: fileFormat(u) };
        });

    const direct = collect(view.text);
    const episodes: Episode[] = [];
    const files: MediaFile[] = [...direct];
    const eps = isSeries ? players.filter((a) => epOf(a.href) || item.type === 'series') : players;
    await pool(eps, 6, async (a) => {
      const r = await getText(ctx, a.href);
      const found = collect(r.text, r.url || a.href);
      const label = (a.text || '').trim() || decodeURIComponent(a.href);
      const p = parseName(label);
      const n = epOf(a.href);
      if (isSeries && eps.length > 1) {
        episodes.push({ season: n?.season ?? p.season ?? 1, episode: n?.episode ?? p.episode ?? episodes.length + 1, title: label, files: found.length ? found : [{ url: a.href, name: label, format: 'web' }] });
      } else files.push(...found);
    });
    if (!files.length && !episodes.length && players[0]) files.push({ url: players[0].href, name: 'Play on website', format: 'web' });
    episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
    return { files: dedupe(files), episodes: episodes.length ? episodes : undefined, overview, poster };
  },
};

export function dedupe(files: MediaFile[]): MediaFile[] {
  const s = new Set<string>();
  return files.filter((f) => (s.has(f.url) ? false : (s.add(f.url), true)));
}

export async function cardsFrom(ctx: Ctx, url: string) {
  const r = await getText(ctx, url);
  return parseCards(r.text, r.url || url);
}
