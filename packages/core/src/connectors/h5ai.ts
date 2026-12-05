/**
 * h5ai (DhakaFlix 172.16.50.x, Discovery cdnN.discoveryftp.net).
 * Uses h5ai's JSON API — one POST per folder returns children with modification times.
 *   POST <dir>?  {"action":"get","items":{"href":"<dir path>","what":1}}
 * Falls back to parsing the HTML listing when the API is disabled.
 */
import { getText, safeJson, type Ctx } from '../http';
import { anchors } from '../html';
import { decodeName } from '../net';
import type { DirEntry } from '../types';
import type { Connector } from './base';
import { resolveDirectoryItem, walkDirectory, type Lister } from './dirwalk';

interface H5aiItem {
  href: string;
  time?: number;
  size?: number | null;
}

export const h5aiList: Lister = async (ctx, dirUrl) => {
  const u = new URL(dirUrl);
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  const dirPath = u.pathname;
  try {
    const res = await ctx.http({
      url: u.origin + dirPath + '?',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ action: 'get', items: { href: dirPath, what: 1 } }),
      timeoutMs: 20000,
    });
    const data = safeJson<{ items?: H5aiItem[] }>(res.text);
    if (!Array.isArray(data.items)) throw new Error('no items');
    return childrenOf(data.items, dirPath, u.origin);
  } catch {
    return htmlList(ctx, u.toString());
  }
};

export function childrenOf(items: H5aiItem[], dirPath: string, originUrl: string): DirEntry[] {
  const out: DirEntry[] = [];
  // compare decoded paths: servers differ in how they encode "&", "(", "'" ...
  const dir = decodeName(dirPath);
  for (const it of items) {
    if (!it.href) continue;
    const href = decodeName(it.href);
    if (href === dir || !href.startsWith(dir)) continue;
    const rest = href.slice(dir.length);
    const isDir = rest.endsWith('/');
    const seg = isDir ? rest.slice(0, -1) : rest;
    if (!seg || seg.includes('/')) continue; // only direct children
    out.push({
      name: seg,
      url: originUrl + (/%[0-9a-f]{2}/i.test(it.href) ? it.href : encodeURI(it.href)),
      isDir,
      size: typeof it.size === 'number' ? it.size : undefined,
      mtime: typeof it.time === 'number' ? it.time : undefined,
    });
  }
  return out;
}

/** Fallback: parse links of an h5ai / any HTML listing that are direct children of the folder. */
export async function htmlList(ctx: Ctx, dirUrl: string): Promise<DirEntry[]> {
  const res = await getText(ctx, dirUrl);
  const base = new URL(res.url || dirUrl);
  const dirPath = base.pathname.endsWith('/') ? base.pathname : base.pathname + '/';
  const seen = new Set<string>();
  const out: DirEntry[] = [];
  for (const a of anchors(res.text, base.toString())) {
    const u = new URL(a.href);
    if (u.origin !== base.origin || u.search || !u.pathname.startsWith(dirPath)) continue;
    const rest = u.pathname.slice(dirPath.length);
    const isDir = rest.endsWith('/');
    const seg = isDir ? rest.slice(0, -1) : rest;
    if (!seg || seg.includes('/') || seg.startsWith('_h5ai') || seen.has(seg)) continue;
    seen.add(seg);
    out.push({ name: decodeName(seg), url: u.toString(), isDir });
  }
  return out;
}

export const h5ai: Connector = {
  kind: 'h5ai',
  scan: (ctx, server, opts) => walkDirectory(ctx, server, h5aiList, opts),
  resolve: (ctx, _server, item) => resolveDirectoryItem(ctx, item, h5aiList),
};
