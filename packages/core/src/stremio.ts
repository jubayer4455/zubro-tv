/**
 * Stremio addon protocol, shared by
 *   • the PC app (Janala Hub)  → http://127.0.0.1:7777/stremio/manifest.json  (live, full library)
 *   • the online directory      → https://…workers.dev/stremio/manifest.json  (crowd-shared, per ISP)
 * Spec: https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md
 */
import { freshness, type Title } from './catalog';
import { search } from './search';
import type { Episode, MediaFile, MediaType } from './types';

export const GENRES = ['Bangla', 'Hindi', 'English', 'South Indian', 'Dual Audio', 'Korean', 'Animation', 'Anime', 'Action', 'Thriller', 'Comedy', 'Horror', 'Documentary', 'Foreign', '4K'];
const PAGE = 100;

export interface StreamSource {
  serverName: string;
  files: MediaFile[];
  episodes?: Episode[];
}

export interface AddonBackend {
  /** every title this viewer can reach */
  catalog(): Promise<Title[]> | Title[];
  /** playable files for a title, per server */
  resolve(t: Title): Promise<StreamSource[]>;
}

export interface StremioMeta {
  id: string;
  type: MediaType;
  name: string;
  poster?: string;
  posterShape?: 'poster';
  background?: string;
  description?: string;
  releaseInfo?: string;
  imdbRating?: string;
  genres?: string[];
  cast?: string[];
  director?: string[];
  runtime?: string;
  logo?: string;
  videos?: { id: string; title: string; season: number; episode: number; released: string }[];
  behaviorHints?: Record<string, unknown>;
}

export function manifest(o: { id: string; name: string; description: string; version: string; logo?: string; background?: string }) {
  const extra = [
    { name: 'search', isRequired: false },
    { name: 'genre', isRequired: false, options: GENRES },
    { name: 'skip', isRequired: false },
  ];
  return {
    id: o.id,
    version: o.version,
    name: o.name,
    description: o.description,
    logo: o.logo,
    background: o.background,
    types: ['movie', 'series'],
    idPrefixes: ['janala:'],
    resources: ['catalog', 'meta', 'stream'],
    catalogs: [
      { type: 'movie', id: 'janala-new', name: 'ZUBRO TV · নতুন মুভি', extra },
      { type: 'series', id: 'janala-new', name: 'ZUBRO TV · নতুন সিরিজ', extra },
      { type: 'movie', id: 'janala-trending', name: 'ZUBRO TV · ট্রেন্ডিং', extra: [{ name: 'skip', isRequired: false }] },
      { type: 'series', id: 'janala-trending', name: 'ZUBRO TV · ট্রেন্ডিং', extra: [{ name: 'skip', isRequired: false }] },
    ],
    behaviorHints: { configurable: false, configurationRequired: false },
  };
}

export const stremioId = (key: string) => 'janala:' + encodeURIComponent(key);
export function parseId(id: string): { key: string; season?: number; episode?: number } | null {
  const m = /^janala:([^:]+)(?::(\d+):(\d+))?$/.exec(id);
  if (!m) return null;
  return { key: decodeURIComponent(m[1]), season: m[2] ? Number(m[2]) : undefined, episode: m[3] ? Number(m[3]) : undefined };
}

export function toMeta(t: Title): StremioMeta {
  const m = t.meta;
  return {
    id: stremioId(t.key),
    type: t.type,
    name: m?.title || t.title,
    poster: m?.poster || t.poster || t.posterCandidates[0],
    posterShape: 'poster',
    background: m?.backdrop,
    description: m?.overview,
    releaseInfo: t.year ? String(t.year) : undefined,
    imdbRating: m?.rating ? m.rating.toFixed(1) : undefined,
    genres: m?.genres?.length ? m.genres : t.categories.slice(0, 4),
    cast: m?.cast,
    director: m?.director,
    runtime: m?.runtime,
  };
}

/** parse "search=x&skip=100&genre=Bangla" */
export function parseExtra(s?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!s) return out;
  for (const part of s.split('&')) {
    const i = part.indexOf('=');
    if (i > 0) out[decodeURIComponent(part.slice(0, i))] = decodeURIComponent(part.slice(i + 1));
  }
  return out;
}

const human = (n?: number) => (!n ? '' : n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB');

export function toStreams(sources: StreamSource[], season?: number, episode?: number) {
  const streams: Record<string, unknown>[] = [];
  for (const s of sources) {
    let files = s.files;
    if (season !== undefined) files = s.episodes?.find((e) => e.season === season && e.episode === episode)?.files ?? (!s.episodes?.length && season === 1 && episode === 1 ? s.files : []);
    for (const f of files) {
      const line = [f.quality, human(f.size)].filter(Boolean).join(' · ');
      if (f.format === 'web') {
        streams.push({ name: 'ZUBRO TV', title: `${s.serverName}\n${f.name}`, externalUrl: f.url });
        continue;
      }
      streams.push({
        name: `ZUBRO TV\n${f.quality ?? ''}`.trim(),
        title: `${s.serverName}${line ? ' · ' + line : ''}\n${f.name}`.slice(0, 200),
        url: f.url,
        subtitles: f.subs?.map((x, i) => ({ id: `${i}`, url: x.url, lang: /eng/i.test(x.label) ? 'eng' : /বাংলা|ben|bangla/i.test(x.label) ? 'ben' : /hindi|hin/i.test(x.label) ? 'hin' : x.label })),
        behaviorHints: { notWebReady: !/\.mp4(\?|$)/i.test(f.url) || f.format === 'hls', bingeGroup: `janala-${s.serverName}-${f.quality ?? ''}` },
      });
    }
  }
  return streams;
}

export interface AddonResponse {
  status: number;
  body: unknown;
  /** seconds the client may cache it */
  cache?: number;
}

/** Route one Stremio request: `path` like "/catalog/movie/janala-new/skip=100.json" (after the addon base). */
export async function handleStremio(path: string, backend: AddonBackend, man: ReturnType<typeof manifest>): Promise<AddonResponse> {
  if (path === '/manifest.json') return { status: 200, body: man, cache: 3600 };
  const m = /^\/(catalog|meta|stream)\/(movie|series)\/([^/]+?)(?:\/([^/]+))?\.json$/.exec(path);
  if (!m) return { status: 404, body: { err: 'not found' } };
  const [, resource, type, rawId, rawExtra] = m;
  const id = decodeURIComponent(rawId);

  if (resource === 'catalog') {
    const extra = parseExtra(rawExtra);
    const skip = Math.max(0, Number(extra.skip) || 0);
    let list = (await backend.catalog()).filter((t) => t.type === type);
    if (extra.search) list = search(list, extra.search, 200);
    else if (id === 'janala-trending') list = list.filter((t) => t.hits > 0 || (t.meta?.rating ?? 0) >= 7).sort((a, b) => b.hits - a.hits || (b.meta?.rating ?? 0) - (a.meta?.rating ?? 0));
    else list = [...list].sort((a, b) => freshness(b) - freshness(a));
    if (extra.genre) list = list.filter((t) => (extra.genre === '4K' ? t.quality === '2160p' || t.categories.includes('4K') : t.categories.includes(extra.genre) || t.tags.includes(extra.genre)));
    return { status: 200, body: { metas: list.slice(skip, skip + PAGE).map(toMeta) }, cache: 600 };
  }

  const p = parseId(id);
  if (!p) return { status: 200, body: resource === 'meta' ? { meta: null } : { streams: [] } };
  const t = (await backend.catalog()).find((x) => x.key === p.key);
  if (!t) return { status: 200, body: resource === 'meta' ? { meta: null } : { streams: [] }, cache: 60 };

  if (resource === 'meta') {
    const meta = toMeta(t);
    if (t.type === 'series') {
      const sources = await backend.resolve(t);
      const seen = new Map<string, Episode>();
      for (const s of sources) for (const e of s.episodes ?? []) if (!seen.has(`${e.season}:${e.episode}`)) seen.set(`${e.season}:${e.episode}`, e);
      const base = new Date(freshness(t) || Date.UTC(t.year ?? 2000, 0, 1));
      meta.videos = [...seen.values()]
        .sort((a, b) => a.season - b.season || a.episode - b.episode)
        .map((e) => ({ id: `${stremioId(t.key)}:${e.season}:${e.episode}`, title: e.title && e.title !== t.title && !/^S\d+\s*E\d+$/i.test(e.title) ? e.title : `Episode ${e.episode}`, season: e.season, episode: e.episode, released: base.toISOString() }));
      if (!meta.videos.length && sources.some((s) => s.files.length)) meta.videos = [{ id: `${stremioId(t.key)}:1:1`, title: t.title, season: 1, episode: 1, released: base.toISOString() }];
    }
    return { status: 200, body: { meta }, cache: 3600 };
  }

  const sources = await backend.resolve(t);
  return { status: 200, body: { streams: toStreams(sources, p.season, p.episode) }, cache: 300 };
}
