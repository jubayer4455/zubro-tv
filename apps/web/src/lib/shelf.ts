/**
 * Phone version of the PC's shelf sharing (apps/hub/src/shelf.ts): after a scan, the newest titles of
 * each server are resolved to playable links and sent to the directory, so they show up in the
 * nationwide Janala Stremio addon. Lighter than the PC (fewer titles, 3 at a time, every 6 hours),
 * public servers only, only changes are uploaded, and off when "share servers" is off.
 * On a PC with the hub, the hub does this instead.
 */
import { connectorFor, hasPersonalToken, titleKey, type RawItem, type ServerEntry, type StreamSource, type Title } from '@janala/core';
import { db, onHub } from './db';
import { httpClient } from './http';
import { isAndroid } from './platform';
import { settings } from './settings';
import { useStore } from './store';

const PER_SERVER = 150;
const RESOLVE_AGAIN = 4 * 86400_000;
const UPLOAD_AGAIN = 7 * 86400_000;
const EVERY = 6 * 3600_000;

interface Entry {
  at: number;
  hash: string;
  sent: number;
  streams: StreamSource | null;
}

const slim = (s: StreamSource): StreamSource => ({
  serverName: s.serverName,
  files: s.files.filter((f) => f.format !== 'web').slice(0, 4),
  episodes: s.episodes?.slice(0, 150).map((e) => ({ ...e, files: e.files.filter((f) => f.format !== 'web').slice(0, 2) })),
});

async function sha1(text: string) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let busy = false;
export async function shareFromPhone(itemsOf: (id: string) => RawItem[]) {
  if (busy || onHub || !isAndroid() || settings.get().shareServers === false) return;
  const last = Number(localStorage.getItem('janala:shelf-at') || 0);
  if (Date.now() - last < EVERY) return;
  busy = true;
  const cache = (await db.get<Record<string, Entry>>('shelf-cache')) ?? {};
  const base = settings.get().directoryUrl.replace(/\/+$/, '');
  const http = httpClient();
  try {
    const byKey = new Map<string, Title>(useStore.getState().catalog.map((t) => [t.key, t]));
    const servers = useStore.getState().servers.filter((s: ServerEntry) => s.enabled !== false && s.reachable && !s.secret && connectorFor(s.kind));
    for (const s of servers) {
      const newest = itemsOf(s.id)
        .filter((it) => !it.tags?.includes('CAM'))
        .sort((a, b) => (b.addedAt ?? (b.year ? Date.UTC(b.year, 0) : 0)) - (a.addedAt ?? (a.year ? Date.UTC(a.year, 0) : 0)))
        .slice(0, PER_SERVER);
      const todo: { t: Title; it: RawItem; ck: string }[] = [];
      for (const it of newest) {
        const t = byKey.get(titleKey(it.title, it.year, it.type));
        if (t) todo.push({ t, it, ck: `${s.id}|${it.ref}` });
      }
      let i = 0;
      await Promise.all(
        [0, 1, 2].map(async () => {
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
      const send: { ck: string; hash: string; payload: unknown }[] = [];
      for (const { t, ck } of todo) {
        const c = cache[ck];
        if (!c?.streams || (!c.streams.files.length && !c.streams.episodes?.length)) continue;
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
        const hash = await sha1(JSON.stringify(payload));
        if (c.hash === hash && Date.now() - c.sent < UPLOAD_AGAIN) continue;
        send.push({ ck, hash, payload });
      }
      for (let k = 0; k < send.length; k += 100) {
        const chunk = send.slice(k, k + 100);
        const r = await fetch(`${base}/v1/catalog`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ server: { id: s.id, url: s.url, name: s.name, kind: s.kind }, titles: chunk.map((c) => c.payload) }),
        });
        if (!r.ok) break;
        for (const c of chunk) Object.assign(cache[c.ck], { hash: c.hash, sent: Date.now() });
      }
      await db.set('shelf-cache', cache);
    }
    localStorage.setItem('janala:shelf-at', String(Date.now()));
  } catch {
    /* offline — next time */
  } finally {
    busy = false;
  }
}

/** Live TV channels for the addon's "লাইভ টিভি" catalog — from phones and PCs alike (no resolving needed). */
let chBusy = false;
export async function shareChannels() {
  if (chBusy || settings.get().shareServers === false) return;
  if (Date.now() - Number(localStorage.getItem('janala:channels-at') || 0) < EVERY) return;
  chBusy = true;
  const base = settings.get().directoryUrl.replace(/\/+$/, '');
  try {
    const chans = useStore.getState().channels;
    let sent = 0;
    for (const s of useStore.getState().servers.filter((x) => (x.kind === 'm3u' || x.kind === 'livetv') && x.reachable && !x.secret && x.enabled !== false)) {
      // LiveTV panel links carry a personal session that expires in minutes → those stay on this device
      const list = chans.filter((c) => c.serverId === s.id && !hasPersonalToken(c.url)).map((c) => ({ name: c.name, logo: c.logo, category: c.category, url: c.url }));
      if (!list.length) continue;
      const r = await fetch(`${base}/v1/channels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ server: { url: s.url, name: s.name, kind: s.kind }, channels: list.slice(0, 800) }),
      }).catch(() => null);
      if (r?.ok) sent++;
    }
    if (sent) localStorage.setItem('janala:channels-at', String(Date.now()));
  } finally {
    chBusy = false;
  }
}
