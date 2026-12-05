/**
 * Subtitles from the internet, automatically: OpenSubtitles (the biggest, always-updated
 * subtitle database) through Stremio's free public OpenSubtitles service — no key needed.
 * Looked up by the IMDb id we already get with the movie details.
 */
import { httpClient } from './http';

const OS = localStorage.getItem('janala:os') || 'https://opensubtitles-v3.strem.io';

export interface OnlineSub {
  url: string;
  lang: string; // ISO 639-2 (eng, ben, hin…)
  label: string;
}

const NAMES: Record<string, string> = { eng: 'English', ben: 'বাংলা', hin: 'Hindi', ara: 'Arabic', urd: 'Urdu', spa: 'Spanish' };
const WANT = ['ben', 'eng', 'hin'];

export async function onlineSubs(imdbId: string, type: 'movie' | 'series', season?: number, episode?: number): Promise<OnlineSub[]> {
  const id = type === 'series' && season !== undefined ? `${imdbId}:${season}:${episode}` : imdbId;
  try {
    const r = await httpClient()({ url: `${OS}/subtitles/${type}/${id}.json`, timeoutMs: 12000 });
    if (r.status !== 200) return [];
    const list = (JSON.parse(r.text) as { subtitles?: { url: string; lang: string }[] }).subtitles ?? [];
    const out: OnlineSub[] = [];
    for (const lang of WANT) {
      // the service lists the most-downloaded (usually best-synced) first; keep 2 per language
      list
        .filter((s) => s.lang === lang && /^https?:\/\//.test(s.url))
        .slice(0, 2)
        .forEach((s, i) => out.push({ url: s.url, lang, label: `${NAMES[lang] ?? lang}${i ? ' ' + (i + 1) : ''} · Online` }));
    }
    return out;
  } catch {
    return [];
  }
}
