/**
 * "Paste any link and it just works": detects what kind of server a URL is,
 * extracts personal sessions, and discovers partner servers linked from portals.
 */
import { getJson, type Ctx } from './http';
import { anchors, titleOf } from './html';
import { decodeName, extractSession, isAllowedServerUrl, isPrivateIPv4, normalizeUrl, origin, serverIdFor, stripSecrets } from './net';
import type { ServerEntry, ServerKind } from './types';

export interface Detection {
  kind: ServerKind;
  name: string;
  url: string;
  roots?: string[];
  secret?: ServerEntry['secret'];
  /** other servers this page links to (portals, "Partner FTP" pages) */
  discovered: string[];
}

const NOT_SERVERS = /(facebook|fb\.com|youtube|youtu\.be|google|gstatic|twitter|x\.com|instagram|linkedin|wa\.me|whatsapp|t\.me|telegram|play\.google|apple\.com|tiktok|cdn\.|jsdelivr|unpkg|cloudflare|tmdb|imdb|wikipedia|bootstrapcdn|fonts\.)/i;

function cleanName(title: string, url: string): string {
  const t = title.replace(/\s*[-|–:]\s*(powered by.*|index.*|home)$/i, '').replace(/^index of\s*/i, '').trim();
  const generic = /^(index|home|welcome|h5ai|directory|files?|ftp|untitled|document|nginx|apache.*|it works!?|\/)$/i.test(t);
  return (t && !generic && t.length < 60 ? t : '') || new URL(url).host;
}

export function discoverLinks(html: string, pageUrl: string): string[] {
  const here = new URL(pageUrl);
  const set = new Set<string>();
  for (const a of anchors(html, pageUrl)) {
    let u: URL;
    try {
      u = new URL(a.href);
    } catch {
      continue;
    }
    if (u.host === here.host || NOT_SERVERS.test(u.host) || !isAllowedServerUrl(u.toString())) continue;
    if (!isPrivateIPv4(u.hostname) && !/ftp|flix|movie|cine|media|play|tv|bdix|server|cds|cdn|vod|stream|hub/i.test(u.host + u.pathname)) continue;
    set.add(stripSecrets(u.toString()));
  }
  return [...set].slice(0, 200);
}

export async function detectServer(ctx: Ctx, input: string): Promise<Detection> {
  const url = normalizeUrl(input);
  if (!isAllowedServerUrl(url)) throw new Error('This address is not allowed');
  const session = extractSession(url);
  const res = await ctx.http({ url, timeoutMs: 10000 });
  if (res.status >= 400 && res.status !== 401 && res.status !== 403) throw new Error(`Server answered ${res.status}`);
  const final = res.url || url;
  const text = res.text;
  const name = cleanName(titleOf(text), final);
  const discovered = discoverLinks(text, final);
  const rootPath = new URL(final).pathname;
  const roots = rootPath !== "/" && rootPath.endsWith("/") ? [decodeName(rootPath)] : undefined;
  const base = origin(final);

  if (text.trimStart().startsWith('#EXTM3U')) return { kind: 'm3u', name: name || 'IPTV playlist', url: final, discovered: [] };

  if (/channel_logo|\/api\/channels|LiveTV/i.test(text)) {
    try {
      const ch = await getJson<unknown[]>(ctx, base + 'api/channels');
      if (Array.isArray(ch) && ch.length) return { kind: 'livetv', name: name === 'LiveTV' ? `Live TV ${new URL(base).host}` : name, url: base, discovered };
    } catch {
      /* not a panel */
    }
  }
  if (/h5ai/i.test(text)) return { kind: 'h5ai', name, url: base, roots, discovered };
  if (/<title>\s*Index of\s*\//i.test(text) || /<h1>\s*Index of\s*\//i.test(text)) return { kind: 'autoindex', name, url: base, roots, discovered };
  if (/dashboard\.php\?session=|player\.php\?session=/i.test(text) || /dashboard\.php/i.test(final)) {
    const s = session ?? extractSession(final);
    return { kind: 'softin', name, url: base, secret: s ? { session: s } : undefined, discovered };
  }
  if (/\/watch\/(movie|series)\//i.test(text)) return { kind: 'flixhub', name, url: base, discovered };
  if (/load_more_movies\.php|(view|tview)\.php\?id=\d+/i.test(text)) return { kind: 'cms', name, url: base, discovered };

  for (const [kind, path] of [
    ['jellyfin', 'System/Info/Public'],
    ['emby', 'emby/System/Info/Public'],
  ] as const) {
    try {
      const info = await getJson<{ ServerName?: string; ProductName?: string; Id?: string }>(ctx, base + path, { timeoutMs: 6000 });
      if (info && (info.Id || info.ServerName)) {
        const k: ServerKind = /emby/i.test(info.ProductName ?? '') || kind === 'emby' ? 'emby' : 'jellyfin';
        return { kind: k, name: info.ServerName || name, url: base, discovered };
      }
    } catch {
      /* next */
    }
  }
  if (discovered.length >= 2) return { kind: 'portal', name, url: final, discovered };
  throw new Error('Could not recognise this server. Please report it so we can add support.');
}

/** Group discovered links by host → one server per host with its sub-folders as roots. */
export function groupByHost(urls: string[]): { url: string; roots: string[] }[] {
  const m = new Map<string, Set<string>>();
  for (const raw of urls) {
    const u = new URL(raw);
    const key = u.origin + '/';
    if (!m.has(key)) m.set(key, new Set());
    if (u.pathname !== '/' && u.pathname.endsWith('/')) m.get(key)!.add(decodeName(u.pathname));
  }
  return [...m.entries()].map(([url, roots]) => ({ url, roots: [...roots] }));
}

export function toServerEntry(d: Detection, source: ServerEntry['source'] = 'user'): ServerEntry {
  return {
    id: serverIdFor(d.url),
    url: d.url,
    kind: d.kind,
    name: d.name,
    roots: d.roots,
    secret: d.secret,
    source,
    enabled: true,
  };
}

/** Detect a portal's partner servers (best effort, in parallel). */
export async function expandDiscovered(ctx: Ctx, urls: string[], limit = 30): Promise<Detection[]> {
  const groups = groupByHost(urls).slice(0, limit);
  const out: Detection[] = [];
  await Promise.all(
    groups.map(async (g) => {
      try {
        const probeUrl = g.roots[0] ? new URL(encodeURI(g.roots[0]), g.url).toString() : g.url;
        const d = await detectServer(ctx, probeUrl);
        if (d.kind === 'portal') return;
        if ((d.kind === 'h5ai' || d.kind === 'autoindex') && g.roots.length) d.roots = g.roots;
        out.push(d);
      } catch {
        /* unreachable from this ISP or unsupported */
      }
    }),
  );
  return out;
}

/** How fast / reachable is a server from this network? */
export async function probe(ctx: Ctx, url: string, timeoutMs = 3000): Promise<{ ok: boolean; ms: number }> {
  const t0 = Date.now();
  try {
    const r = await ctx.http({ url, method: 'GET', timeoutMs });
    // 401 = alive but wants a login (Emby/Jellyfin); proxies & firewalls answer 403/407 for unreachable hosts
    return { ok: (r.status >= 200 && r.status < 400) || r.status === 401, ms: Date.now() - t0 };
  } catch {
    return { ok: false, ms: Date.now() - t0 };
  }
}
