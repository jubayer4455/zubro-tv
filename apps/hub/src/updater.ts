/**
 * PC auto-update: the app's screens (the web UI) are downloaded from Janala's Cloudflare site
 * into the user's app-data folder and served from there. The .exe itself only changes rarely;
 * when it must, the UI shows a "download the new version" notice.
 *
 * Safety: HTTPS from our own origin, every file checked against the SHA-256 in version.json,
 * new files go to a fresh folder and are switched in only when all of them are verified.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, normalize, sep } from 'node:path';

export const HUB_LEVEL = 5;
const BASE = process.env.ZUBRO_UPDATE_URL || 'https://zubro-tv.vercel.app';
const DATA = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ZubroTV') : join(homedir(), '.zubrotv');
const ROOT = join(DATA, 'web');

interface Manifest {
  version: string;
  minHub: number;
  files: { p: string; h: string }[];
}

const vnum = (v?: string) => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '');
  return m ? Number(m[1]) * 1e8 + Number(m[2]) * 1e5 + Number(m[3]) : 0;
};

/** The newest verified UI on disk, or null → use the one built into the exe. */
export function installedWeb(embeddedVersion: string): { dir: string; version: string } | null {
  try {
    const cur = readFileSync(join(ROOT, 'current'), 'utf8').trim();
    const dir = join(ROOT, cur);
    if (vnum(cur) > vnum(embeddedVersion) && existsSync(join(dir, 'index.html'))) return { dir, version: cur };
  } catch {
    /* nothing installed */
  }
  return null;
}

let running = false;
export async function updateWeb(currentVersion: string, log: (s: string) => void): Promise<string | null> {
  if (running) return null;
  running = true;
  try {
    const r = await fetch(`${BASE}/app/version.json?t=${Date.now()}`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const m = (await r.json()) as Manifest;
    if (!m.version || vnum(m.version) <= vnum(currentVersion) || (m.minHub ?? 1) > HUB_LEVEL) return null;
    const dir = join(ROOT, m.version);
    const tmp = dir + '.part';
    rmSync(tmp, { recursive: true, force: true });
    let next = 0;
    let failed = false;
    const one = async (f: { p: string; h: string }) => {
      const target = normalize(join(tmp, f.p));
      if (!target.startsWith(tmp + sep)) throw new Error('bad path');
      const res = await fetch(`${BASE}/app/${f.p.split('/').map(encodeURIComponent).join('/')}`, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`${f.p}: ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (createHash('sha256').update(buf).digest('hex') !== f.h) throw new Error(`${f.p}: checksum`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, buf);
    };
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (next < m.files.length && !failed) {
          try {
            await one(m.files[next++]);
          } catch (e) {
            failed = true;
            log('update failed: ' + (e instanceof Error ? e.message : e));
          }
        }
      }),
    );
    if (failed) {
      rmSync(tmp, { recursive: true, force: true });
      return null;
    }
    rmSync(dir, { recursive: true, force: true });
    renameSync(tmp, dir);
    writeFileSync(join(ROOT, 'current'), m.version);
    // keep only the newest two
    for (const d of readdirSync(ROOT)) if (d !== m.version && d !== 'current' && d !== currentVersion && !d.endsWith('.part')) rmSync(join(ROOT, d), { recursive: true, force: true });
    log(`Janala updated to ${m.version}`);
    return m.version;
  } catch {
    return null; // offline etc. — try again later
  } finally {
    running = false;
  }
}
