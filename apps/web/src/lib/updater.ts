/**
 * Silent background auto-update for ZUBRO TV:
 *  • Android phone / TV : downloads the new web bundle silently in the background, switches on next launch
 *  • PC app (hub)       : the hub itself updates the web UI silently in apps/hub/src/updater.ts
 *  • Never shows intrusive download popups on startup.
 */
import { APP_VERSION, UPDATE_BASE, vnum, type VersionInfo } from './version';
import { isAndroid } from './platform';

const CHECK_EVERY = 6 * 3600_000;

async function latest(): Promise<VersionInfo | null> {
  try {
    const r = await fetch(`${UPDATE_BASE}/app/version.json?t=${Date.now()}`, { cache: 'no-store' });
    return r.ok ? ((await r.json()) as VersionInfo) : null;
  } catch {
    return null;
  }
}

async function androidUpdate(v: VersionInfo) {
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
  const cur = await CapacitorUpdater.current();
  const running = cur.bundle.version === 'builtin' ? APP_VERSION : cur.bundle.version;
  if (vnum(v.version) <= vnum(running)) return;
  const b = await CapacitorUpdater.download({ url: `${UPDATE_BASE}/app/bundle.zip?v=${v.version}`, version: v.version });
  await CapacitorUpdater.next({ id: b.id });
}

export async function checkForUpdates() {
  if (!isAndroid()) return;
  const v = await latest();
  if (!v) return;
  try {
    await androidUpdate(v);
  } catch {
    /* never let background updates disturb the user */
  }
}

export async function initUpdater() {
  if (isAndroid()) {
    try {
      const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
      await CapacitorUpdater.notifyAppReady();
    } catch {
      /* plugin missing in older builds */
    }
  }
  setTimeout(checkForUpdates, 12000);
  setInterval(checkForUpdates, CHECK_EVERY);
}
