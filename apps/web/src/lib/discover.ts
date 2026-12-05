/**
 * Auto-discovery: Janala ships a list of ~1000 known BDIX FTP / media / live-TV servers
 * (collected from public community lists). On first start — and every few days — it checks
 * which of them answer on the user's current connection and adds the ones it understands.
 * Different ISP ⇒ different servers, all automatic.
 */
import { probe, type Ctx } from '@janala/core';
import { isOldEngine, platform } from './platform';
import { settings } from './settings';

export interface Known {
  u: string;
  n?: string;
  tv?: 1;
}

let cache: Promise<Known[]> | null = null;
export function knownServers(): Promise<Known[]> {
  cache ??= import('./known-servers.json').then((m) => (m.default ?? m) as Known[]);
  return cache;
}

export interface ProbeHit {
  url: string;
  ms: number;
}

/** Probe many URLs; reports each one as it finishes. Uses the hub's batch endpoint when available. */
export async function probeAll(ctx: Ctx, urls: string[], onEach: (url: string, ok: boolean, ms: number) => void, signal?: AbortSignal) {
  const hs = settings.get().hubUrl;
  const hub = hs ? hs.replace(/\/+$/, '') : platform() === 'hub' ? '' : null;
  if (hub !== null) {
    try {
      for (let start = 0; start < urls.length; start += 500) {
        const chunk = urls.slice(start, start + 500);
        const r = await fetch(hub + '/probe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urls: chunk, timeoutMs: 3000 }),
          signal,
        });
        if (!r.ok || !r.body) throw new Error('no batch probe');
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl);
            buf = buf.slice(nl + 1);
            if (!line) continue;
            const x = JSON.parse(line) as { i: number; ok: boolean; ms: number };
            onEach(chunk[x.i], x.ok, x.ms);
          }
        }
      }
      return;
    } catch (e) {
      if (signal?.aborted) return;
      // older hub without /probe → fall back to one-by-one
      void e;
    }
  }
  let i = 0;
  await Promise.all(
    // an old TV chokes on 24 parallel checks (every server then looks 4-5 s slow and the remote stops responding)
    Array.from({ length: isOldEngine() ? 6 : 24 }, async () => {
      while (i < urls.length && !signal?.aborted) {
        const u = urls[i++];
        const r = await probe(ctx, u, 3000);
        onEach(u, r.ok, r.ms);
      }
    }),
  );
}
