/**
 * Forgiving search for people who type (or SAY) titles in Bangla or English:
 *   "জেইলার" → matches "Jailer",  "avngers endgam" → "Avengers: Endgame"
 * Works by comparing normalised text AND consonant skeletons, so spelling and
 * Bangla→English transliteration differences don't matter much.
 */
import type { Title } from './catalog';

const BN: Record<string, string> = {
  অ: 'o', আ: 'a', ই: 'i', ঈ: 'i', উ: 'u', ঊ: 'u', ঋ: 'ri', এ: 'e', ঐ: 'oi', ও: 'o', ঔ: 'ou',
  ক: 'k', খ: 'kh', গ: 'g', ঘ: 'gh', ঙ: 'ng', চ: 'ch', ছ: 'ch', জ: 'j', ঝ: 'jh', ঞ: 'n',
  ট: 't', ঠ: 'th', ড: 'd', ঢ: 'dh', ণ: 'n', ত: 't', থ: 'th', দ: 'd', ধ: 'dh', ন: 'n',
  প: 'p', ফ: 'f', ব: 'b', ভ: 'bh', ম: 'm', য: 'j', র: 'r', ল: 'l', শ: 'sh', ষ: 'sh', স: 's', হ: 'h',
  ড়: 'r', ঢ়: 'rh', য়: 'y', ৎ: 't', 'ং': 'ng', 'ঃ': 'h', 'ঁ': 'n',
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', '্': '',
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

/** Devanagari (Hindi voice search results) → rough Latin. */
const HI: Record<string, string> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au',
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'ch', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h',
  क़: 'k', ख़: 'kh', ग़: 'g', ज़: 'z', ड़: 'r', ढ़: 'rh', फ़: 'f', 'ं': 'n', 'ँ': 'n', 'ः': 'h',
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', '्': '', '़': '',
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

/** Bangla and Hindi script → rough Latin, so spoken titles match English file names. */
export function banglaToLatin(s: string): string {
  let out = '';
  for (const ch of s.normalize('NFC')) out += BN[ch] ?? HI[ch] ?? ch;
  return out;
}
export const toLatin = banglaToLatin;

export function norm(s: string): string {
  return banglaToLatin(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** consonant skeleton: "jailer" → "jlr", "jeilar" → "jlr" */
export function skeleton(s: string): string {
  return norm(s)
    .replace(/ph/g, 'f')
    .replace(/(kh|gh)/g, (m) => m[0])
    .replace(/(ch|sh|th|dh|bh|jh)/g, (m) => m[0])
    .replace(/[aeiouyw\s]/g, '')
    .replace(/(.)\1+/g, '$1');
}

function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

interface Prepared {
  n: string;
  sk: string;
}
// each title is normalised once, not on every keystroke
const cache = new WeakMap<Title, Prepared>();
function prep(t: Title): Prepared {
  let c = cache.get(t);
  if (!c) {
    c = { n: norm(t.title), sk: skeleton(t.title) };
    cache.set(t, c);
  }
  return c;
}

interface Query {
  q: string; // normalised, without year
  year?: number;
  words: string[];
  sk: string;
}
function prepareQuery(raw: string): Query | null {
  const nq = norm(raw);
  if (!nq) return null;
  const year = nq.match(/\b(19|20)\d{2}\b/)?.[0];
  const q = year ? nq.replace(year, '').trim() : nq;
  return { q, year: year ? +year : undefined, words: q.split(' ').filter((w) => w.length > 1), sk: skeleton(q) };
}

function scorePrepared(Q: Query, t: Title): number {
  const { n: nt, sk: st } = prep(t);
  const { q } = Q;
  let s = 0;
  if (nt === q) s = 100;
  else if (nt.startsWith(q)) s = 80;
  else if (q.length >= 2 && nt.includes(q)) s = 60;
  else {
    const hit = Q.words.reduce((a, w) => a + (nt.includes(w) ? 1 : 0), 0);
    if (Q.words.length && hit === Q.words.length) s = 55;
    else if (hit) s = 20 + (25 * hit) / Q.words.length;
    const sq = Q.sk;
    // typo-tolerant matching is the expensive part: only for titles that start alike
    if (sq.length >= 2 && st[0] === sq[0]) {
      if (st === sq) s = Math.max(s, 70);
      else if (st.startsWith(sq)) s = Math.max(s, 50);
      else {
        const d = lev(sq, st.slice(0, sq.length + 1), 2);
        if (d <= Math.max(1, Math.floor(sq.length / 4))) s = Math.max(s, 40 - d * 5);
      }
    }
    if (q.length >= 4 && nt[0] === q[0] && s < 45) {
      const d = lev(q, nt.slice(0, q.length + 2), 3);
      if (d <= 2) s = Math.max(s, 45 - d * 5);
    }
  }
  if (s && Q.year && t.year === Q.year) s += 15;
  if (s) s += Math.min(5, t.sources.length);
  return s;
}

export function scoreTitle(q: string, t: Title): number {
  const Q = prepareQuery(q);
  return Q ? scorePrepared(Q, t) : 0;
}

export function search(catalog: Title[], q: string, limit = 60): Title[] {
  const Q = prepareQuery(q);
  if (!Q) return [];
  const out: [Title, number][] = [];
  for (const t of catalog) {
    const s = scorePrepared(Q, t);
    if (s >= 30) out.push([t, s]);
  }
  return out
    .sort((a, b) => b[1] - a[1] || (b[0].year ?? 0) - (a[0].year ?? 0))
    .slice(0, limit)
    .map(([t]) => t);
}
