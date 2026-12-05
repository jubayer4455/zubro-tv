/** Client for the free community directory (Cloudflare Worker). Everything here is best-effort. */
import type { Meta, ServerEntry, ServerKind } from '@janala/core';
import { stripSecrets } from '@janala/core';
import { settings } from './settings';

export interface DirServer {
  id: string;
  url: string;
  kind: ServerKind;
  name: string;
  roots?: string[];
  verified: boolean;
  admin?: boolean;
  reach: { asn: number; isp: string; ok: number; fail: number }[];
}

export const directoryBase = () => {
  if (typeof location !== 'undefined' && /\.vercel\.app$/i.test(location.hostname)) {
    return location.origin;
  }
  return settings.get().directoryUrl.replace(/\/+$/, '').replace('://zubro-tv.vercel.app', '://zubrotv.vercel.app');
};
const base = directoryBase;

async function call<T>(path: string, init?: RequestInit, timeout = 8000): Promise<T | null> {
  const b = base();
  const first = await callOnce<T>(b, path, init, timeout);
  if (!first.network || !b.startsWith('https:')) return first.data;
  // Never downgrade to http: from an https: web origin (browsers block Mixed Content)
  if (typeof location !== 'undefined' && location.protocol === 'https:') return first.data;
  // old TVs on file:// can't check some newer https certificates → try plain http
  return (await callOnce<T>('http:' + b.slice(6), path, init, timeout)).data;
}

async function callOnce<T>(b: string, path: string, init: RequestInit | undefined, timeout: number): Promise<{ network: boolean; data: T | null }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(b + path, { ...init, signal: ctrl.signal });
    if (!r.ok) return { network: false, data: null };
    return { network: false, data: (await r.json()) as T };
  } catch {
    return { network: true, data: null };
  } finally {
    clearTimeout(t);
  }
}

const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const directory = {
  whoami: () => call<{ asn: number; isp: string; city?: string }>('/v1/whoami'),
  servers: async () => (await call<{ servers: DirServer[] }>(`/v1/servers?t=${Date.now()}`, { cache: 'no-store' }))?.servers ?? [],
  serversFull: () => call<{ servers: DirServer[]; syncHash?: string }>(`/v1/servers?t=${Date.now()}`, { cache: 'no-store' }),
  /** Share a server. Secrets are stripped here AND again on the server. */
  submit(s: ServerEntry) {
    if (!settings.get().shareServers || s.kind === 'portal') return Promise.resolve(null);
    return call('/v1/servers', post({ url: stripSecrets(s.url), kind: s.kind, name: s.name, roots: s.roots }));
  },
  reach: (results: { id: string; ok: boolean; kind?: string }[]) => (results.length ? call('/v1/reach', post({ results })) : Promise.resolve(null)),
  report: (id: string, reason: string) => call('/v1/report', post({ id, reason })),
  meta: (q: string, year: number | undefined, type: string) =>
    call<Meta | null>(`/v1/meta?q=${encodeURIComponent(q)}&y=${year ?? ''}&t=${type}`, undefined, 10000),
  trending: async () => (await call<{ items: (Meta & { type: string })[] }>('/v1/trending'))?.items ?? [],
  newPair: () => call<{ code: string }>('/v1/pair', { method: 'POST' }),
  pollPair: (code: string) => call<{ url: string | null }>('/v1/pair/' + code),
  pairUrl: (code: string) => `${base()}/pair/${code}`,
};

/** Once a day: tells the directory "one device used Janala today" with a random id (nothing else). */
export function sayHello() {
  try {
    const day = new Date().toDateString();
    if (localStorage.getItem('janala:hello-day') === day) return;
    let dev = localStorage.getItem('janala:dev-id');
    if (!dev) {
      dev = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('janala:dev-id', dev);
    }
    void call('/v1/hello', post({ dev })).then((r) => {
      if (r) localStorage.setItem('janala:hello-day', day);
    });
  } catch {
    /* private mode or no storage */
  }
}
