/**
 * Merges titles from every reachable server into one Netflix-style catalog:
 * the same movie found on 4 servers becomes ONE card with 4 sources.
 */
import { titleKey } from './parse';
import type { MediaType, RawItem } from './types';

export interface Meta {
  tmdbId?: number;
  poster?: string;
  backdrop?: string;
  overview?: string;
  rating?: number;
  genres?: string[];
  title?: string;
  year?: number;
  imdbId?: string;
  cast?: string[];
  director?: string[];
  runtime?: string;
  /** YouTube id of the official trailer */
  trailer?: string;
}

export interface Title {
  key: string;
  title: string;
  year?: number;
  type: MediaType;
  poster?: string;
  posterCandidates: string[];
  addedAt?: number;
  categories: string[];
  tags: string[];
  quality?: string;
  hits: number;
  sources: RawItem[];
  meta?: Meta;
}

const QUALITY_RANK: Record<string, number> = { '2160p': 5, '1080p': 4, '720p': 3, '576p': 2, '480p': 1, '360p': 0 };

export function buildCatalog(items: Iterable<RawItem>, metas: Map<string, Meta> = new Map()): Title[] {
  const map = new Map<string, Title>();
  for (const it of items) {
    if (!it.title || it.title.length < 1) continue;
    const key = titleKey(it.title, it.year, it.type);
    let t = map.get(key);
    if (!t) {
      t = {
        key,
        title: it.title,
        year: it.year,
        type: it.type,
        posterCandidates: [],
        categories: [],
        tags: [],
        hits: 0,
        sources: [],
      };
      map.set(key, t);
    }
    t.sources.push(it);
    if (!t.poster && it.poster) t.poster = it.poster;
    for (const p of it.posterCandidates ?? []) if (t.posterCandidates.length < 6) t.posterCandidates.push(p);
    if (it.addedAt && (!t.addedAt || it.addedAt > t.addedAt)) t.addedAt = it.addedAt;
    for (const c of it.categories) if (!t.categories.includes(c)) t.categories.push(c);
    for (const g of it.tags ?? []) if (!t.tags.includes(g)) t.tags.push(g);
    if (it.quality && (QUALITY_RANK[it.quality] ?? -1) > (QUALITY_RANK[t.quality ?? ''] ?? -1)) t.quality = it.quality;
    t.hits += it.hits ?? 0;
  }
  for (const t of map.values()) {
    const m = metas.get(t.key);
    if (m) applyMeta(t, m);
  }
  return [...map.values()];
}

export function applyMeta(t: Title, m: Meta) {
  t.meta = m;
  if (m.poster) t.poster = m.poster;
  for (const g of m.genres ?? []) {
    const cat = GENRE_TO_ROW[g];
    if (cat && !t.categories.includes(cat)) t.categories.push(cat);
  }
}

const GENRE_TO_ROW: Record<string, string> = {
  Animation: 'Animation',
  Documentary: 'Documentary',
  Horror: 'Horror',
  Comedy: 'Comedy',
  Action: 'Action',
  Thriller: 'Thriller',
  Romance: 'Romance',
  'Science Fiction': 'Sci-Fi',
  'Sci-Fi & Fantasy': 'Sci-Fi',
  Crime: 'Crime',
  Family: 'Family',
};

/** Recency score: real "added" time if known, else release year. */
export function freshness(t: Title): number {
  return t.addedAt ?? (t.year ? Date.UTC(t.year, 0, 1) : 0);
}

export interface Row {
  id: string;
  title: string;
  titleBn: string;
  items: Title[];
}

const ROWS: [string, string, string, (t: Title) => boolean][] = [
  ['bangla', 'Bangla', 'বাংলা', (t) => t.categories.includes('Bangla')],
  ['hindi', 'Hindi', 'হিন্দি', (t) => t.categories.includes('Hindi')],
  ['english', 'Hollywood', 'হলিউড', (t) => t.categories.includes('English')],
  ['south', 'South Indian', 'সাউথ ইন্ডিয়ান', (t) => t.categories.includes('South Indian')],
  ['dual', 'Dual Audio', 'ডুয়াল অডিও', (t) => t.categories.includes('Dual Audio') || t.tags.includes('Dual Audio')],
  ['korean', 'Korean', 'কোরিয়ান', (t) => t.categories.includes('Korean')],
  ['animation', 'Animation & Kids', 'অ্যানিমেশন ও কিডস', (t) => t.categories.includes('Animation')],
  ['anime', 'Anime', 'অ্যানিমে', (t) => t.categories.includes('Anime')],
  ['action', 'Action', 'অ্যাকশন', (t) => t.categories.includes('Action')],
  ['thriller', 'Thriller & Crime', 'থ্রিলার', (t) => t.categories.includes('Thriller') || t.categories.includes('Crime')],
  ['comedy', 'Comedy', 'কমেডি', (t) => t.categories.includes('Comedy')],
  ['horror', 'Horror', 'হরর', (t) => t.categories.includes('Horror')],
  ['documentary', 'Documentary', 'ডকুমেন্টারি', (t) => t.categories.includes('Documentary')],
  ['foreign', 'World Cinema', 'বিশ্ব সিনেমা', (t) => t.categories.includes('Foreign')],
  ['4k', '4K Ultra HD', '৪কে', (t) => t.quality === '2160p' || t.categories.includes('4K')],
  ['wrestling', 'WWE & Wrestling', 'রেসলিং', (t) => t.categories.includes('Wrestling')],
  ['shows', 'TV Shows & Awards', 'টিভি শো', (t) => t.categories.includes('TV Shows')],
];

/** Row ids a viewer can pin to the top of Home (Settings → "সবার ওপরে"). */
export const PINNABLE_ROWS = ROWS.map(([id, en, bn]) => ({ id, en, bn }));

/**
 * opts.pin: row ids the viewer chose to keep on top (right after "Continue watching").
 * opts.watched: keys of titles the household actually watched — categories they watch most move up by themselves.
 */
export function buildRows(catalog: Title[], opts: { trending?: Set<string>; perRow?: number; continueKeys?: string[]; pin?: string[]; watched?: string[] } = {}): Row[] {
  const per = opts.perRow ?? 40;
  const byFresh = [...catalog].filter((t) => !t.tags.includes('CAM')).sort((a, b) => freshness(b) - freshness(a));
  const rows: Row[] = [];
  const add = (id: string, title: string, titleBn: string, items: Title[], min = 3) => {
    if (items.length >= min) rows.push({ id, title, titleBn, items: items.slice(0, per) });
  };
  if (opts.continueKeys?.length) {
    const byKey = new Map(catalog.map((t) => [t.key, t]));
    add('continue', 'Continue watching', 'আবার দেখুন', opts.continueKeys.map((k) => byKey.get(k)).filter(Boolean) as Title[], 1);
  }
  const trending = opts.trending?.size
    ? catalog.filter((t) => opts.trending!.has(t.meta?.tmdbId ? `tmdb:${t.meta.tmdbId}` : t.key))
    : [...catalog].filter((t) => t.hits > 0).sort((a, b) => b.hits - a.hits);
  add('trending', 'Trending now', 'এখন ট্রেন্ডিং', trending);
  add('new', 'Just added', 'নতুন এসেছে', byFresh);
  add('new-movies', 'New movies', 'নতুন মুভি', byFresh.filter((t) => t.type === 'movie'));
  add('new-series', 'New TV & web series', 'নতুন সিরিজ', byFresh.filter((t) => t.type === 'series'));
  for (const [id, en, bn, test] of ROWS) add(id, en, bn, byFresh.filter(test));
  add('top', 'Top rated', 'সেরা রেটিং', [...catalog].filter((t) => (t.meta?.rating ?? 0) >= 7.5).sort((a, b) => (b.meta!.rating ?? 0) - (a.meta!.rating ?? 0)));

  // personal order: pinned rows first, then categories this household watches most
  const pin = opts.pin ?? [];
  const score = new Map<string, number>();
  if (opts.watched?.length) {
    const byKey = new Map(catalog.map((t) => [t.key, t]));
    const seen = opts.watched.map((k) => byKey.get(k)).filter(Boolean) as Title[];
    for (const [id, , , test] of ROWS) score.set(id, seen.filter(test).length);
  }
  const head = rows.filter((r) => r.id === 'continue');
  const pinned = pin.map((id) => rows.find((r) => r.id === id)).filter(Boolean) as Row[];
  const loved = rows
    .filter((r) => !pin.includes(r.id) && (score.get(r.id) ?? 0) >= 2)
    .sort((a, b) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0))
    .slice(0, 3);
  const used = new Set([...head, ...pinned, ...loved]);
  return [...head, ...pinned, ...loved, ...rows.filter((r) => !used.has(r))];
}

/** All titles in one canonical category, newest first (for the "See all" pages). */
export function byCategory(catalog: Title[], cat: string, type?: MediaType): Title[] {
  return catalog
    .filter((t) => (!type || t.type === type) && (cat === 'all' || t.categories.includes(cat)))
    .sort((a, b) => freshness(b) - freshness(a));
}
