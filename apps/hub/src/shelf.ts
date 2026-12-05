/**
 * Feeds the nationwide ZUBRO TV Stremio addon. For every server in this PC's library, the newest
 * titles are resolved to playable links and sent to the directory — per server, so anyone in
 * Bangladesh who can reach that server gets them in Stremio, whatever their ISP.
 * Only public addresses/links are sent (never sessions or passwords). Runs a few minutes after
 * start and every 6 hours; only changes are uploaded. Off when the app's "share" setting is off.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connectorFor, hasPersonalToken, titleKey, type HttpClient, type RawItem, type ServerEntry, type StreamSource, type Title } from '../../../packages/core/src/index';
import { loadLibrary } from './library';

const DIRECTORY = process.env.ZUBRO_DIRECTORY_URL || 'https://zubro-tv.vercel.app';
const PER_SERVER = 400;
const RESOLVE_AGAIN = 4 * 86400_000;
const UPLOAD_AGAIN = 7 * 86400_000;

interface Entry {
  at: number; // resolved
  hash: string; // of the uploaded data
  sent: number; // uploaded
  streams: StreamSource | null;
}

function slim(s: StreamSource): StreamSource {
  return {
    serverName: s.serverName,
    files: s.files.filter((f) => f.format !== 'web').slice(0, 4),
    episodes: s.episodes?.slice(0, 150).map((e) => ({ ...e, files: e.files.filter((f) => f.format !== 'web').slice(0, 2) })),
  };
}

let busy = false;
export async function shareShelf(libDir: string, http: HttpClient, log: (s: string) => void) {
  if (busy) return;
  try {
    const prefs = JSON.parse(readFileSync(join(libDir, 'prefs.json'), 'utf8')) as { shareServers?: boolean };
    if (prefs.shareServers === false) return;
  } catch {
    /* no prefs yet → default on, like the app */
  }
  busy = true;
  const cacheFile = join(libDir, 'shelf-cache.json');
  let cache: Record<string, Entry> = {};
  try {
    cache = JSON.parse(readFileSync(cacheFile, 'utf8'));
  } catch {
    /* first run */
  }
  let total = 0;
  try {
    const lib = loadLibrary(libDir);
    const byKey = new Map<string, Title>(lib.catalog.map((t) => [t.key, t]));
    const items = (s: ServerEntry): RawItem[] => {
      try {
        return JSON.parse(readFileSync(join(libDir, ('items:' + s.id).replace(/:/g, '~') + '.json'), 'utf8'));
      } catch {
        return [];
      }
    };
    for (const s of lib.servers) {
      if (s.secret || !connectorFor(s.kind)) continue; // personal logins stay private
      const newest = items(s)
        .filter((it) => !it.tags?.includes('CAM'))
        .sort((a, b) => (b.addedAt ?? (b.year ? Date.UTC(b.year, 0) : 0)) - (a.addedAt ?? (a.year ? Date.UTC(a.year, 0) : 0)))
        .slice(0, PER_SERVER);
      const todo: { t: Title; it: RawItem; ck: string }[] = [];
      for (const it of newest) {
        const t = byKey.get(titleKey(it.title, it.year, it.type));
        if (t) todo.push({ t, it, ck: `${s.id}|${it.ref}` });
      }
      // resolve what's new or stale (4 at a time)
      let i = 0;
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          while (i < todo.length) {
            const { it, ck } = todo[i++];
            const c = cache[ck];
            if (c && Date.now() - c.at < RESOLVE_AGAIN) continue;
            try {
              const r = await connectorFor(s.kind)!.resolve({ http }, s, it);
              cache[ck] = { at: Date.now(), hash: c?.hash ?? '', sent: c?.sent ?? 0, streams: slim({ serverName: s.name, files: r.files, episodes: r.episodes }) };
            } catch {
              cache[ck] = { at: Date.now(), hash: c?.hash ?? '', sent: c?.sent ?? 0, streams: null };
            }
          }
        }),
      );
      // upload only what changed
      const send = todo
        .map(({ t, ck }) => {
          const c = cache[ck];
          if (!c?.streams || (!c.streams.files.length && !c.streams.episodes?.length)) return null;
          const payload = {
            key: t.key,
            title: t.title,
            year: t.year,
            type: t.type,
            poster: t.poster?.startsWith('http') ? t.poster : undefined,
            addedAt: t.addedAt,
            categories: t.categories,
            tags: t.tags,
            quality: t.quality,
            hits: t.hits,
            meta: t.meta,
            streams: c.streams,
          };
          const hash = createHash('sha1').update(JSON.stringify(payload)).digest('hex');
          if (c.hash === hash && Date.now() - c.sent < UPLOAD_AGAIN) return null;
          return { ck, hash, payload };
        })
        .filter((x): x is NonNullable<typeof x> => !!x);
      for (let k = 0; k < send.length; k += 150) {
        const chunk = send.slice(k, k + 150);
        const r = await fetch(`${DIRECTORY}/v1/catalog`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ server: { id: s.id, url: s.url, name: s.name, kind: s.kind }, titles: chunk.map((c) => c.payload) }),
          signal: AbortSignal.timeout(60000),
        });
        if (!r.ok) break;
        for (const c of chunk) Object.assign(cache[c.ck], { hash: c.hash, sent: Date.now() });
        total += chunk.length;
      }
      writeFileSync(cacheFile, JSON.stringify(cache));
    }
    // live TV channels for the addon's "লাইভ টিভি" catalog
    let chTotal = 0;
    for (const s of lib.servers) {
      if (s.secret || (s.kind !== 'm3u' && s.kind !== 'livetv') || s.enabled === false || s.reachable === false) continue;
      let list: { name: string; logo?: string; category?: string; url: string }[] = [];
      try {
        list = JSON.parse(readFileSync(join(libDir, ('channels:' + s.id).replace(/:/g, '~') + '.json'), 'utf8'));
      } catch {
        continue;
      }
      // LiveTV panel links carry a personal session that expires in minutes → those stay on this PC
      list = Array.isArray(list) ? list.filter((c) => typeof c?.url === 'string' && !hasPersonalToken(c.url)) : [];
      if (!list.length) continue;
      const r = await fetch(`${DIRECTORY}/v1/channels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ server: { url: s.url, name: s.name, kind: s.kind }, channels: list.slice(0, 800).map((c) => ({ name: c.name, logo: c.logo, category: c.category, url: c.url })) }),
        signal: AbortSignal.timeout(60000),
      }).catch(() => null);
      if (r?.ok) chTotal += list.length;
    }
    if (chTotal) log(`Shared ${chTotal} live TV channels with ZUBRO TV Stremio users`);
    if (total) log(`Shared ${total} titles with ZUBRO TV Stremio users across Bangladesh`);
  } catch {
    /* offline — next time */
  } finally {
    try {
      writeFileSync(cacheFile, JSON.stringify(cache));
    } catch {
      /* ignore */
    }
    busy = false;
  }
}
