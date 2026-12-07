/**
 * Persistence.
 *  • Opened from the PC app (hub): the library lives on the PC (/store/…), so Brave, Edge, the TV
 *    browser and phones on the Wi-Fi all share one Janala. IndexedDB keeps a local copy.
 *  • Elsewhere: IndexedDB (memory fallback on very old TVs).
 */
import { createStore, get, set, del } from 'idb-keyval';

let store: ReturnType<typeof createStore> | null = null;
const mem = new Map<string, unknown>();
try {
  store = createStore('janala', 'kv');
} catch {
  store = null;
}

export const onHub = typeof window !== 'undefined' && (window as unknown as { __BDIX_HUB__?: boolean }).__BDIX_HUB__ === true;
const hubUrl = (key: string) => `/store/${encodeURIComponent(key)}`;

async function local<T>(key: string): Promise<T | undefined> {
  if (!store) return mem.get(key) as T | undefined;
  try {
    return (await get(key, store)) as T | undefined;
  } catch {
    return mem.get(key) as T | undefined;
  }
}

async function saveLocal(key: string, value: unknown) {
  mem.set(key, value);
  if (!store) return;
  try {
    await set(key, value, store);
  } catch {
    /* quota / private mode: keep in memory */
  }
}

// writes to the PC are queued per key so a slow big write can't land after a newer one
const pending = new Map<string, Promise<unknown>>();
function saveHub(key: string, value: unknown) {
  const prev = pending.get(key) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(() => fetch(hubUrl(key), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value ?? null) }))
    .catch(() => {});
  pending.set(key, next);
  return next;
}

export const db = {
  async get<T>(key: string): Promise<T | undefined> {
    if (onHub) {
      try {
        const r = await fetch(hubUrl(key), { cache: 'no-store' });
        if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) {
          const v = (await r.json()) as T;
          // On PC Hub, /store/ already persists multi-MB VOD caches on local disk; avoid duplicating 50-100 MB into IndexedDB on every cold start
          if (!key.startsWith('items:') && key !== 'metas') saveLocal(key, v);
          return v;
        }
        if (r.status === 404) {
          // first time on this PC: move what this browser already had onto the PC
          const old = await local<T>(key);
          if (old !== undefined) saveHub(key, old);
          return old;
        }
      } catch {
        /* hub unreachable → local copy */
      }
    }
    return local<T>(key);
  },
  async set(key: string, value: unknown) {
    await saveLocal(key, value);
    if (onHub) saveHub(key, value);
  },
  async del(key: string) {
    mem.delete(key);
    if (store) await del(key, store).catch(() => {});
    if (onHub) fetch(hubUrl(key), { method: 'DELETE' }).catch(() => {});
  },
};
