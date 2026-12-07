/**
 * Movie / series details (IMDb rating, story, genres, cast, poster) with no API key:
 * Cinemeta — the free, public IMDb-based catalogue used by Stremio.
 * Falls back to the community directory (TMDB) when Cinemeta has nothing.
 */
import type { Meta } from '@janala/core';
import { directory } from './directory';

const CINEMETA = localStorage.getItem('janala:cinemeta') || 'https://v3-cinemeta.strem.io';

interface CMeta {
  id: string;
  name: string;
  type?: string;
  poster?: string;
  background?: string;
  description?: string;
  releaseInfo?: string;
  year?: string | number;
  imdbRating?: string;
  genres?: string[];
  genre?: string[];
  cast?: string[];
  director?: string[] | string;
  runtime?: string;
  trailers?: { source: string; type?: string }[];
  trailerStreams?: { ytId: string }[];
}

async function getJson<T>(url: string, ms = 9000): Promise<T | null> {
  const r = await getJsonOnce<T>(url, ms);
  if (r.ok || !r.network || !url.startsWith('https:')) return r.data;
  if (typeof location !== 'undefined' && location.protocol === 'https:') return r.data;
  // old TVs on file:// can't check some newer https certificates → same address over plain http
  return (await getJsonOnce<T>('http:' + url.slice(6), ms)).data;
}

async function getJsonOnce<T>(url: string, ms: number): Promise<{ ok: boolean; network: boolean; data: T | null }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    return { ok: r.ok, network: false, data: r.ok ? ((await r.json()) as T) : null };
  } catch {
    return { ok: false, network: true, data: null };
  } finally {
    clearTimeout(t);
  }
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
const yearOf = (m: CMeta) => Number(String(m.releaseInfo ?? m.year ?? '').slice(0, 4)) || undefined;

/** share of words the two names have in common (0…1) */
function overlap(a: string, b: string) {
  const A = new Set(a.split(' ').filter(Boolean));
  const B = new Set(b.split(' ').filter(Boolean));
  if (!A.size || !B.size) return 0;
  let same = 0;
  for (const w of A) if (B.has(w)) same++;
  return same / Math.max(A.size, B.size);
}

/** The name has to match on its own — a matching year alone never picks a different film
 *  ("Jeevan Bheema Yojana" must not become "Jeevan Ya Bheema Con?"). */
function pick(list: CMeta[], q: string, year?: number): CMeta | undefined {
  const nq = norm(q);
  let best: CMeta | undefined;
  let bestScore = -1;
  for (const m of list.slice(0, 12)) {
    const n = norm(m.name);
    const ov = overlap(n, nq);
    const name = n === nq ? 10 : (n.startsWith(nq + ' ') || nq.startsWith(n + ' ')) && ov >= 0.5 ? 5 : ov >= 0.75 ? 4 : 0;
    if (!name) continue;
    let score = name;
    const y = yearOf(m);
    if (year && y) score += y === year ? 6 : Math.abs(y - year) === 1 ? 3 : -8;
    if (score > bestScore) (best = m), (bestScore = score);
  }
  return bestScore >= 4 ? best : undefined;
}

export { pick as pickCinemeta };

export async function cinemeta(q: string, year: number | undefined, type: string): Promise<Meta | null> {
  const kind = type === 'series' ? 'series' : 'movie';
  const search = await getJson<{ metas?: CMeta[] }>(`${CINEMETA}/catalog/${kind}/top/search=${encodeURIComponent(q)}.json`);
  const hit = search?.metas && pick(search.metas, q, year);
  if (!hit) return null;
  const full = (await getJson<{ meta?: CMeta }>(`${CINEMETA}/meta/${kind}/${hit.id}.json`))?.meta ?? hit;
  const rating = Number(full.imdbRating);
  const director = Array.isArray(full.director) ? full.director : full.director ? [full.director] : undefined;
  return {
    imdbId: hit.id,
    title: full.name,
    year: yearOf(full) ?? year,
    poster: full.poster?.replace(/^http:/, 'https:'),
    backdrop: full.background?.replace(/^http:/, 'https:'),
    overview: full.description,
    rating: rating > 0 ? Math.round(rating * 10) / 10 : undefined,
    genres: full.genres ?? full.genre,
    cast: full.cast?.slice(0, 6),
    director: director?.slice(0, 2),
    runtime: full.runtime,
    trailer: full.trailerStreams?.[0]?.ytId ?? full.trailers?.find((x) => !x.type || x.type === 'Trailer')?.source,
  };
}

/** Best available details: Cinemeta first (no key needed), then the directory (TMDB). */
export async function fetchMeta(q: string, year: number | undefined, type: string): Promise<Meta | null> {
  const a = await cinemeta(q, year, type);
  if (a?.overview && a.poster) return a;
  const b = await directory.meta(q, year, type);
  if (!a) return b;
  return b ? { ...b, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) } : a;
}
