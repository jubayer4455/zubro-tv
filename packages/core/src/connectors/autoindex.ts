/** Plain "Index of /" listings from Apache, nginx, lighttpd, IIS, Caddy ... */
import { getText } from '../http';
import { anchors } from '../html';
import { decodeName } from '../net';
import type { DirEntry } from '../types';
import type { Connector } from './base';
import { resolveDirectoryItem, walkDirectory, type Lister } from './dirwalk';

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

export function parseListingDate(text: string): number | undefined {
  let m = text.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  m = text.match(/(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2})/);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) return Date.UTC(+m[3], MONTHS[m[2].toLowerCase()], +m[1], +m[4], +m[5]);
  m = text.match(/(\d{4})-([A-Za-z]{3})-(\d{1,2}) (\d{2}):(\d{2})/);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) return Date.UTC(+m[1], MONTHS[m[2].toLowerCase()], +m[3], +m[4], +m[5]);
  return undefined;
}

export function parseSize(text: string): number | undefined {
  const m = text.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*([KMGT])i?B?(?:\s|$)/i) || text.match(/(?:^|\s)(\d{4,})(?:\s|$)/);
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  const unit = (m[2] || '').toUpperCase();
  const mul = unit === 'K' ? 1024 : unit === 'M' ? 1024 ** 2 : unit === 'G' ? 1024 ** 3 : unit === 'T' ? 1024 ** 4 : 1;
  return Math.round(n * mul);
}

export function parseAutoindex(html: string, pageUrl: string): DirEntry[] {
  const base = new URL(pageUrl);
  const dirPath = base.pathname.endsWith('/') ? base.pathname : base.pathname + '/';
  const out: DirEntry[] = [];
  const seen = new Set<string>();
  for (const a of anchors(html, base.toString())) {
    const u = new URL(a.href);
    if (u.origin !== base.origin || u.search || !u.pathname.startsWith(dirPath)) continue;
    const rest = u.pathname.slice(dirPath.length);
    const isDir = rest.endsWith('/');
    const seg = isDir ? rest.slice(0, -1) : rest;
    if (!seg || seg.includes('/') || seen.has(seg)) continue;
    seen.add(seg);
    // the date/size follow the link on the same line (pre) or in the same table row
    const tail = html.slice(a.end, a.end + 400).split(/\n|<\/tr>/i)[0].replace(/<[^>]+>/g, ' ');
    out.push({ name: decodeName(seg), url: u.toString(), isDir, mtime: parseListingDate(tail), size: isDir ? undefined : parseSize(tail) });
  }
  return out;
}

export const autoindexList: Lister = async (ctx, dirUrl) => {
  const url = dirUrl.endsWith('/') ? dirUrl : dirUrl + '/';
  const res = await getText(ctx, url);
  return parseAutoindex(res.text, res.url || url);
};

export const autoindex: Connector = {
  kind: 'autoindex',
  scan: (ctx, server, opts) => walkDirectory(ctx, server, autoindexList, opts),
  resolve: (ctx, _server, item) => resolveDirectoryItem(ctx, item, autoindexList),
};
