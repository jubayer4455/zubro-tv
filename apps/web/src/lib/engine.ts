/**
 * The brain of the app:
 *   1. load saved servers + cached titles instantly (works offline)
 *   2. fetch the community list, probe which servers work on THIS ISP
 *   3. scan working servers in the background, newest first
 *   4. merge everything into one catalog and fetch posters/info for what's on screen
 */
import { startTransition } from 'react';
import {
  buildCatalog,
  buildRows,
  connectorFor,
  detectServer,
  expandDiscovered,
  hashId,
  isLiveKind,
  isPrivateIPv4,
  parseM3U,
  probe,
  titleKey,
  toServerEntry,
  type Channel,
  type Ctx,
  type Episode,
  type MediaFile,
  type Meta,
  type RawItem,
  type Row,
  type ServerEntry,
  type Title,
} from '@janala/core';
import type { WorkerReq, WorkerRes } from './catalog.worker';
import { db } from './db';
import { directory, directoryBase } from './directory';
import { settings } from './settings';
import { knownServers, probeAll } from './discover';
import { fetchMeta } from './meta';
import { canBrowseServers, httpClient } from './http';
import { isOldEngine } from './platform';
import { shareChannels, shareFromPhone } from './shelf';
import { indexProgressByTitle, useStore, toast, type Progress } from './store';
import { t } from './i18n';

const ctx = (): Ctx => ({ http: httpClient() });
const RESCAN_AFTER = 6 * 3600_000;
/** Bumped when crawler logic changes so Android TVs immediately upgrade stale/truncated cached scans */
const SCAN_SCHEMA = 2;
/** old, slow TV engine → lighter background work (see isOldEngine) */
const LITE = isOldEngine();
/** an old TV (often 2 GB RAM, much of it used by the TV itself) keeps a balanced set of newest Movies + Series per server */
const LITE_PER_SERVER = 3500;
function newestFirst(list: RawItem[]): RawItem[] {
  if (!LITE || list.length <= LITE_PER_SERVER) return list;
  const byAge = (a: RawItem, b: RawItem) => (b.addedAt ?? 0) - (a.addedAt ?? 0);
  const series = list.filter((x) => x.type === 'series').sort(byAge);
  const movies = list.filter((x) => x.type !== 'series').sort(byAge);
  if (!series.length || !movies.length) return [...list].sort(byAge).slice(0, LITE_PER_SERVER);
  const seriesQuota = Math.min(series.length, Math.floor(LITE_PER_SERVER * 0.45));
  const movieQuota = Math.min(movies.length, LITE_PER_SERVER - seriesQuota);
  const extraSeries = Math.min(series.length - seriesQuota, LITE_PER_SERVER - seriesQuota - movieQuota);
  return [...series.slice(0, seriesQuota + extraSeries), ...movies.slice(0, movieQuota)];
}

const items = new Map<string, RawItem[]>();
let metas = new Map<string, Meta | null>();
let trendingIds = new Set<string>();
let rebuildTimer: ReturnType<typeof setTimeout> | null = null;

function enabledServers() {
  return useStore.getState().servers.filter((s) => s.enabled !== false);
}

let catalogWorker: Worker | null | false = null;
let workerBusy = false;
let workerPending = false;

function getCatalogWorker(): Worker | null {
  if (catalogWorker === false) return null;
  if (catalogWorker) return catalogWorker;
  if (typeof Worker === 'undefined') {
    catalogWorker = false;
    return null;
  }
  try {
    const w = new Worker(new URL('./catalog.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<WorkerRes>) => {
      workerBusy = false;
      const { catalog, rows } = e.data;
      applyCatalogResult(catalog, rows);
      if (workerPending) {
        workerPending = false;
        rebuild();
      }
    };
    w.onerror = () => {
      workerBusy = false;
      catalogWorker = false;
      rebuild();
    };
    catalogWorker = w;
    return w;
  } catch {
    catalogWorker = false;
    return null;
  }
}

let snapshotTimer: ReturnType<typeof setTimeout> | null = null;
function applyCatalogResult(catalog: Title[], rows: Row[]) {
  startTransition(() => {
    useStore.setState({ catalog, rows });
  });
  queueMeta(rows.flatMap((r) => r.items.slice(0, 16)));
  if (rows.length) {
    if (snapshotTimer) clearTimeout(snapshotTimer);
    snapshotTimer = setTimeout(() => {
      const compact: Row[] = rows.map((r) => ({ ...r, items: r.items.slice(0, 20) }));
      void db.set('home-snapshot', compact);
    }, 2000);
  }
}

function serverUrlKey(raw: string): string {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const port = u.port ? ':' + u.port : '';
    const path = u.pathname.replace(/\/+$/, '');
    return `${host}${port}${path}`;
  } catch {
    return raw.toLowerCase().replace(/\/+$/, '');
  }
}

async function dedupeServersList(list: ServerEntry[]): Promise<{ servers: ServerEntry[]; changed: boolean }> {
  const rank = (s: ServerEntry) => (s.source === 'user' ? 3 : s.source === 'directory' ? 2 : 1) + (s.lastScan ? 0.5 : 0);
  const kept = new Map<string, ServerEntry>();
  const dropIds: string[] = [];
  for (const s of list) {
    if (isLiveKind(s.kind)) {
      kept.set('id:' + s.id, s);
      continue;
    }
    const key = serverUrlKey(s.url);
    const existing = kept.get(key);
    if (!existing) {
      kept.set(key, s);
    } else if (rank(s) > rank(existing)) {
      dropIds.push(existing.id);
      const merged: ServerEntry = {
        ...s,
        enabled: s.userDisabled ? false : s.enabled !== false && existing.enabled !== false,
        reachable: s.reachable ?? existing.reachable,
        latencyMs: s.latencyMs ?? existing.latencyMs,
        lastScan: s.lastScan ?? existing.lastScan,
      };
      kept.set(key, merged);
      const oldItems = items.get(existing.id);
      if (oldItems?.length && !(items.get(s.id)?.length)) items.set(s.id, oldItems);
      items.delete(existing.id);
    } else {
      dropIds.push(s.id);
      if (existing.lastScan === undefined && s.lastScan !== undefined) {
        existing.lastScan = s.lastScan;
      }
      const dupItems = items.get(s.id);
      if (dupItems?.length && !(items.get(existing.id)?.length)) items.set(existing.id, dupItems);
      items.delete(s.id);
    }
  }
  for (const id of dropIds) {
    await db.del('items:' + id);
    await db.del('channels:' + id);
  }
  return { servers: [...kept.values()], changed: dropIds.length > 0 };
}

function rebuild() {
  const live = new Set(enabledServers().filter((s) => s.reachable !== false).map((s) => s.id));
  const all: RawItem[] = [];
  for (const [id, list] of items) if (live.has(id)) for (const it of list) all.push(it);
  const p = useStore.getState().progress;
  const continueKeys = Object.entries(p)
    .filter(([, v]) => v.pos > 60 && v.pos < v.dur * 0.93)
    .sort((a, b) => b[1].at - a[1].at)
    .map(([k]) => k.split('|')[0]);
  const watched = Object.entries(p)
    .filter(([, v]) => v.pos > 120)
    .map(([k]) => k.split('|')[0]);
  const pin = settings.get().pinRows;

  // Use Web Worker for medium/large libraries, with strict single-flight locking (never starve/discard!)
  const w = all.length >= 400 ? getCatalogWorker() : null;
  if (w) {
    if (workerBusy) {
      workerPending = true;
      return;
    }
    workerBusy = true;
    workerPending = false;
    const knownList: [string, Meta][] = [];
    for (const [k, v] of metas) if (v) knownList.push([k, v]);
    const req: WorkerReq = {
      id: 1,
      all,
      metas: knownList,
      opts: {
        trending: [...trendingIds],
        continueKeys: [...new Set(continueKeys)],
        pin,
        watched: [...new Set(watched)],
      },
    };
    w.postMessage(req);
    return;
  }

  workerPending = false;
  const known = new Map<string, Meta>();
  for (const [k, v] of metas) if (v) known.set(k, v);
  const catalog = buildCatalog(all, known);
  const rows = buildRows(catalog, { trending: trendingIds, continueKeys: [...new Set(continueKeys)], pin, watched: [...new Set(watched)] });
  applyCatalogResult(catalog, rows);
}

function scheduleRebuild(ms = 800) {
  if (rebuildTimer) return;
  rebuildTimer = setTimeout(() => {
    rebuildTimer = null;
    rebuild();
  }, ms);
}

async function saveServers() {
  await db.set('servers', useStore.getState().servers);
}

function patchServer(id: string, patch: Partial<ServerEntry>) {
  useStore.setState((s) => ({ servers: s.servers.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
}

// ── metadata (posters, overview, rating) ────────────────────────────────────
const metaQueue: Title[] = [];
let metaRunning = 0;
function queueMeta(titles: Title[]) {
  for (const t of titles) if (!metas.has(t.key) && !metaQueue.includes(t)) metaQueue.push(t);
  pumpMeta();
}
function pumpMeta() {
  while (metaRunning < 6 && metaQueue.length) {
    const tt = metaQueue.shift()!;
    if (metas.has(tt.key)) continue;
    metaRunning++;
    metas.set(tt.key, null);
    fetchMeta(tt.title, tt.year, tt.type)
      .then((m) => {
        if (m) {
          metas.set(tt.key, m);
          scheduleRebuild(1500);
        }
      })
      .finally(() => {
        metaRunning--;
        if (!metaQueue.length) db.set('metas', [...metas].filter(([, v]) => v));
        pumpMeta();
      });
  }
}
export function ensureMeta(tt: Title) {
  if (!metas.has(tt.key)) queueMeta([tt]);
}

// ── servers ─────────────────────────────────────────────────────────────────
async function loadM3uWithFallback(s: ServerEntry): Promise<Channel[]> {
  if (s.rawM3u) return parseM3U(s.rawM3u, s.url, s.id);
  const conn = connectorFor('m3u')!;
  try {
    const ch = await conn.channels!(ctx(), s);
    if (ch.length) return ch;
  } catch {
    /* try proxy fallback if public URL */
  }
  try {
    const host = new URL(s.url).hostname;
    if (!isPrivateIPv4(host)) {
      const r = await fetch(`${directoryBase()}/v1/m3u-proxy?url=${encodeURIComponent(s.url)}&t=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) {
        const txt = await r.text();
        return parseM3U(txt, s.url, s.id);
      }
    }
  } catch {
    /* offline */
  }
  return [];
}

async function scanServer(s: ServerEntry) {
  const conn = connectorFor(s.kind);
  if (!conn) return;
  if (isLiveKind(s.kind)) {
    try {
      const ch = s.kind === 'm3u' ? await loadM3uWithFallback(s) : await conn.channels!(ctx(), s);
      const others = useStore.getState().channels.filter((c) => c.serverId !== s.id);
      useStore.setState({ channels: [...others, ...ch] });
      patchServer(s.id, { reachable: ch.length > 0, lastScan: Date.now() });
      await db.set('channels:' + s.id, ch);
      await saveServers();
    } catch {
      /* offline */
    }
    return;
  }
  // found automatically and never scanned: make sure it's a media server before a full crawl
  if (s.source === 'discovered' && !s.lastScan && !(items.get(s.id)?.length) && !(await hasContent(s))) {
    removeServer(s.id);
    return;
  }
  useStore.setState({ scan: { active: true, server: s.name, items: 0 } });
  const fresh: RawItem[] = [];
  const old = items.get(s.id) ?? [];
  let freshSeries = 0;
  let firstSeriesPainted = false;
  try {
    // an old TV has a weak CPU: crawl gently and refresh the screen rarely, so the remote stays responsive
    for await (const it of conn.scan(ctx(), s, { concurrency: LITE ? 2 : 4, maxItems: LITE ? LITE_PER_SERVER : undefined })) {
      fresh.push(it);
      if (it.type === 'series') freshSeries++;
      const firstPaint = !useStore.getState().rows.length && fresh.length === 40;
      const needUrgentSeriesPaint =
        !firstSeriesPainted &&
        freshSeries >= 12 &&
        !useStore.getState().catalog.some((c) => c.type === 'series');
      const step = LITE ? 600 : 250;
      if (firstPaint || needUrgentSeriesPaint || fresh.length % step === 0) {
        if (needUrgentSeriesPaint) firstSeriesPainted = true;
        // Show new movies & series right away (especially on first scan), keeping older cached ones meanwhile
        const seen = new Set(fresh.map((f) => f.ref));
        items.set(s.id, [...fresh, ...old.filter((o) => !seen.has(o.ref))]);
        useStore.setState({ scan: { active: true, server: s.name, items: fresh.length } });
        scheduleRebuild(firstPaint || needUrgentSeriesPaint ? 80 : LITE ? 8000 : 3500);
      }
    }
    if (!fresh.length && s.source === 'discovered') {
      // found automatically but holds nothing playable → drop it quietly
      removeServer(s.id);
      return;
    }
    const kept = newestFirst(fresh);
    items.set(s.id, kept);
    patchServer(s.id, { lastScan: Date.now(), secret: s.secret });
    await db.set('items:' + s.id, kept);
    await saveServers();
  } catch (e) {
    console.warn('scan failed', s.name, e);
  } finally {
    useStore.setState({ scan: { active: false, items: 0 } });
    scheduleRebuild(100);
  }
}

let lastSyncHash = '';
let syncingAdmin = false;

/**
 * Instant lightweight sync with /v1/servers so any M3U or FTP server added, edited,
 * toggled off, or deleted in the Owner Admin Panel (/admin) updates in the app right away.
 */
export async function syncAdminNow(force = false): Promise<boolean> {
  if (syncingAdmin) return false;
  syncingAdmin = true;
  try {
    const res = await directory.serversFull();
    if (!res?.servers) return false;
    if (!force && res.syncHash && res.syncHash === lastSyncHash) return false;
    if (res.syncHash) lastSyncHash = res.syncHash;

    const dir = res.servers;
    const dirById = new Map(dir.map((d) => [d.id, d]));
    const prev = useStore.getState().servers;
    const next: ServerEntry[] = [];
    const removedIds: string[] = [];
    const toScan: ServerEntry[] = [];

    for (const s of prev) {
      const d = dirById.get(s.id);
      const wasAdminOrLegacyM3u = s.admin || (s.source === 'directory' && s.id.startsWith('s_') && s.kind === 'm3u');
      if (wasAdminOrLegacyM3u && !d) {
        // Admin turned off or deleted this default playlist/server in /admin → remove immediately!
        removedIds.push(s.id);
        continue;
      }
      if (d) {
        const updated: ServerEntry = {
          ...s,
          name: s.source === 'user' ? s.name : d.name,
          url: d.url,
          kind: d.kind,
          roots: s.source === 'user' ? s.roots : d.roots ?? s.roots,
          admin: !!d.admin,
          enabled: s.userDisabled ? false : s.enabled !== false,
        };
        if (updated.enabled !== false && isLiveKind(updated.kind) && (force || s.url !== d.url || !s.lastScan)) {
          toScan.push(updated);
        }
        next.push(updated);
        dirById.delete(s.id);
      } else {
        next.push(s);
      }
    }

    // Newly added servers/playlists from /admin or directory (skip duplicate non-live URLs already saved)
    const knownUrls = new Set(next.filter((x) => !isLiveKind(x.kind)).map((x) => serverUrlKey(x.url)));
    for (const d of dirById.values()) {
      if (!isLiveKind(d.kind) && knownUrls.has(serverUrlKey(d.url))) continue;
      const entry: ServerEntry = {
        id: d.id,
        url: d.url,
        kind: d.kind,
        name: d.name,
        roots: d.roots,
        source: 'directory',
        admin: !!d.admin,
        enabled: true,
        reachable: isLiveKind(d.kind) ? true : undefined,
      };
      next.unshift(entry);
      if (!isLiveKind(d.kind)) knownUrls.add(serverUrlKey(d.url));
      if (isLiveKind(entry.kind)) toScan.push(entry);
    }

    const { servers: deduped } = await dedupeServersList(next);
    if (removedIds.length) {
      const remSet = new Set(removedIds);
      useStore.setState((st) => ({
        servers: deduped,
        channels: st.channels.filter((c) => !remSet.has(c.serverId)),
      }));
      for (const id of removedIds) {
        items.delete(id);
        await db.del('channels:' + id);
        await db.del('items:' + id);
      }
    } else {
      useStore.setState({ servers: deduped });
    }
    await saveServers();

    if (toScan.length) {
      await Promise.all(toScan.map((s) => scanServer(s)));
    }
    rebuild();
    return toScan.length > 0 || removedIds.length > 0;
  } finally {
    syncingAdmin = false;
  }
}

let refreshing = false;
let refreshAgain = false;
/** Probe everything, update the community stats, scan stale servers. */
export async function refresh(force = false) {
  if (refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = true;
  try {
    // 1) sync admin & community servers immediately (handles additions, renames & deletions)
    await syncAdminNow(force);

    // 2) which ones work on this ISP? (M3U playlists are validated by loading channels directly, never dropped by 3.5s probe)
    const list = enabledServers();
    const results: { id: string; ok: boolean; kind?: string }[] = [];
    await Promise.all(
      list.map(async (s) => {
        if (s.kind === 'm3u') {
          patchServer(s.id, { reachable: true, latencyMs: s.latencyMs ?? 50 });
          results.push({ id: s.id, ok: true, kind: s.kind });
          return;
        }
        if (!canBrowseServers()) {
          patchServer(s.id, { reachable: false });
          return;
        }
        const target = s.roots?.[0] ? new URL(encodeURI(s.roots[0]), s.url).toString() : s.url;
        const r = await probe(ctx(), target, 3500);
        patchServer(s.id, { reachable: r.ok, latencyMs: r.ms });
        results.push({ id: s.id, ok: r.ok, kind: s.kind });
      }),
    );
    directory.reach(results);
    await saveServers();
    rebuild();

    // 3) scan (Live TV first, then interleave series-rich servers with lowest-latency servers across 2-3 workers)
    const likelyHasSeries = (s: ServerEntry) =>
      s.kind === 'flixhub' ||
      s.kind === 'cms' ||
      /series|tv|flix|ctgstream|ctgfun|dhaka-?flix|discoveryftp|cineplex|ftp(?:4|6|8|9|11|12)\.circleftp/i.test(s.name + ' ' + s.url);

    const candidates = useStore
      .getState()
      .servers.filter((s) => s.enabled !== false && s.reachable && (force || !s.lastScan || Date.now() - s.lastScan > RESCAN_AFTER || isLiveKind(s.kind)))
      .sort((a, b) => (a.latencyMs ?? 9e9) - (b.latencyMs ?? 9e9));

    const liveTodo = candidates.filter((s) => isLiveKind(s.kind));
    const seriesTodo = candidates.filter((s) => !isLiveKind(s.kind) && likelyHasSeries(s));
    const otherTodo = candidates.filter((s) => !isLiveKind(s.kind) && !likelyHasSeries(s));
    const todo: ServerEntry[] = [...liveTodo];
    for (let idx = 0; idx < Math.max(seriesTodo.length, otherTodo.length); idx++) {
      if (seriesTodo[idx]) todo.push(seriesTodo[idx]);
      if (otherTodo[idx]) todo.push(otherTodo[idx]);
    }

    let i = 0;
    await Promise.all(
      (LITE ? [0, 1] : [0, 1, 2]).map(async () => {
        while (i < todo.length) await scanServer(todo[i++]);
      }),
    );
    // phones feed the online Stremio addon too (PCs do it from the hub)
    shareFromPhone((id) => items.get(id) ?? []);
    shareChannels();
  } finally {
    refreshing = false;
    if (refreshAgain) {
      refreshAgain = false;
      refresh();
    }
  }
}

let initialised = false;
export async function init() {
  if (initialised) return; // must only ever run once per app start
  initialised = true;

  // Phase 1: Ultra-fast cold-start (<40ms) — load lightweight snapshot, servers, progress & cached channels first!
  const [savedServers, prog, snapshot, savedSchema] = await Promise.all([
    db.get<ServerEntry[]>('servers'),
    db.get<Record<string, Progress>>('progress'),
    db.get<Row[]>('home-snapshot'),
    db.get<number>('scan-schema'),
  ]);
  const dedupedInit = await dedupeServersList(savedServers ?? []);
  const servers = dedupedInit.servers;
  let schemaReset = false;
  if (savedSchema !== SCAN_SCHEMA) {
    for (const s of servers) {
      if (!isLiveKind(s.kind)) s.lastScan = undefined;
    }
    schemaReset = true;
    void db.set('scan-schema', SCAN_SCHEMA);
  }
  const progress = prog ?? {};
  const channels: Channel[] = [];
  await Promise.all(
    servers
      .filter((s) => isLiveKind(s.kind) && s.enabled !== false)
      .map(async (s) => {
        channels.push(...((await db.get<Channel[]>('channels:' + s.id)) ?? []));
      }),
  );
  useStore.setState({
    servers,
    progress,
    progressByTitle: indexProgressByTitle(progress),
    rows: snapshot ?? [],
    channels,
    ready: true,
  });
  if (dedupedInit.changed || schemaReset) void saveServers();

  // Phase 2: Hydrate metadata & VOD server libraries in progressive batches so UI populates immediately even without a prior snapshot
  const m = await db.get<[string, Meta][]>('metas');
  metas = new Map(m ?? []);
  const vodServers = servers.filter((s) => !isLiveKind(s.kind) && s.enabled !== false);
  for (let idx = 0; idx < vodServers.length; idx += 4) {
    const batch = vodServers.slice(idx, idx + 4);
    await Promise.all(
      batch.map(async (s) => {
        items.set(s.id, newestFirst((await db.get<RawItem[]>('items:' + s.id)) ?? []));
      }),
    );
    if (!useStore.getState().rows.length && [...items.values()].some((arr) => arr.length > 0)) {
      rebuild();
    }
  }
  // the PC app reads this to know whether it may share to the online Stremio addon
  let lastShare: boolean | undefined;
  const syncPrefs = () => {
    const share = settings.get().shareServers;
    if (share !== lastShare) db.set('prefs', { shareServers: (lastShare = share) });
  };
  syncPrefs();
  settings.subscribe(syncPrefs);
  let pins = JSON.stringify(settings.get().pinRows ?? []);
  settings.subscribe(() => {
    const now = JSON.stringify(settings.get().pinRows ?? []);
    if (now !== pins) (pins = now), scheduleRebuild(50);
  });
  // clean up websites that an older version added as "servers"
  for (const s of servers) if (s.source === 'discovered' && s.lastScan && !isLiveKind(s.kind) && !(items.get(s.id)?.length)) removeServer(s.id);
  rebuild();
  directory.whoami().then((w) => w && useStore.setState({ isp: w.isp }));
  directory.trending().then((list) => {
    const ids = new Set<string>();
    for (const x of list) {
      if (x.tmdbId) ids.add(`tmdb:${x.tmdbId}`);
      if (x.imdbId) ids.add(`imdb:${x.imdbId}`);
      if (x.title) {
        const tp = x.type === 'series' ? 'series' : 'movie';
        ids.add(titleKey(x.title, x.year, tp));
        ids.add(titleKey(x.title, undefined, tp));
      }
    }
    trendingIds = ids;
    scheduleRebuild(500);
  });
  refresh().then(() => discover());
  // Also start ISP server auto-discovery early if few TV/Web Series have been discovered after initial probe
  setTimeout(() => {
    const seriesCount = useStore.getState().catalog.filter((x) => x.type === 'series').length;
    if (seriesCount < 20) void discover();
  }, 6000);
  setInterval(() => (refresh(), discover()), RESCAN_AFTER);
  // Real-time Admin Panel sync: check every 25s while visible & immediately on focus
  setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') void syncAdminNow();
  }, 25_000);
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', () => void syncAdminNow());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void syncAdminNow();
    });
  }
}

/** User typed / scanned / paired a link. Returns how many servers were added. */
export async function addServer(input: string): Promise<{ added: ServerEntry[] }> {
  const d = await detectServer(ctx(), input);
  const found = d.kind === 'portal' ? await expandDiscovered(ctx(), d.discovered) : [d];
  if (d.kind !== 'portal' && d.discovered.length) {
    // partner servers listed on the page ("Partner FTP", portals)
    expandDiscovered(ctx(), d.discovered).then((more) => more.forEach((x) => upsert(toServerEntry(x, 'discovered'))));
  }
  if (!found.length) throw new Error(t('notReachable'));
  const added = found.map((x) => upsert(toServerEntry(x, 'user')));
  return { added };
}

function upsert(s: ServerEntry, opts: { scan?: boolean } = {}): ServerEntry {
  const list = useStore.getState().servers;
  const prev = list.find((x) => x.id === s.id);
  const merged: ServerEntry = prev
    ? { ...prev, ...s, name: prev.source === 'user' ? prev.name : s.name, roots: [...new Set([...(prev.roots ?? []), ...(s.roots ?? [])])], secret: s.secret ?? prev.secret, enabled: prev.enabled === false && s.source === 'discovered' ? false : true, reachable: true }
    : { ...s, reachable: true };
  useStore.setState({ servers: prev ? list.map((x) => (x.id === s.id ? merged : x)) : [merged, ...list] });
  saveServers();
  directory.submit(merged);
  if (opts.scan !== false) scanServer(merged);
  if (merged.latencyMs === undefined) {
    const target = merged.roots?.[0] ? new URL(encodeURI(merged.roots[0]), merged.url).toString() : merged.url;
    probe(ctx(), target, 5000).then((r) => patchServer(merged.id, { latencyMs: r.ms }));
  }
  return merged;
}

/** Does this server actually have movies / channels? (ISP homepages on public lists don't.) */
async function hasContent(e: ServerEntry, ms = 25000): Promise<boolean> {
  const conn = connectorFor(e.kind);
  if (!conn) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    if (isLiveKind(e.kind)) return ((await conn.channels?.(ctx(), e)) ?? []).length > 0;
    for await (const it of conn.scan(ctx(), e, { concurrency: 4, maxItems: 3, signal: ctrl.signal })) {
      if (it.title) return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ── auto-discovery from the built-in list ───────────────────────────────────
const DISCOVER_EVERY = 3 * 24 * 3600_000;
let discovering = false;
/** Try every known BDIX server; add the ones that answer on this connection. */
export async function discover(force = false) {
  if (discovering) return;
  // Hosted web app without a local Hub cannot browse third-party BDIX servers directly (CORS / Mixed Content)
  if (!canBrowseServers()) return;
  // QA / dev runs against mock servers: don't probe the real internet unless asked
  if (!force && localStorage.getItem('janala:dev') === '1') return;
  const last = (await db.get<number>('discoveredAt')) ?? 0;
  // an app update that brings new known servers checks again right away, not after 3 days
  const knownCount = (await knownServers()).length;
  const checkedCount = (await db.get<number>('discoveredCount')) ?? 0;
  if (!force && Date.now() - last < DISCOVER_EVERY && knownCount <= checkedCount) return;
  discovering = true;
  try {
    const known = await knownServers();
    const have = new Set(useStore.getState().servers.map((s) => s.id));
    const haveUrls = new Set(useStore.getState().servers.filter((s) => !isLiveKind(s.kind)).map((s) => serverUrlKey(s.url)));
    const byUrl = new Map(known.map((k) => [k.u, k]));
    const total = known.length;
    let done = 0;
    let found = 0;
    useStore.setState({ discovery: { active: true, done, total, found } });
    const hits: { url: string; ms: number }[] = [];
    await probeAll(ctx(), known.map((k) => k.u), (url, ok, ms) => {
      done++;
      if (ok) hits.push({ url, ms });
      if (done % (LITE ? 100 : 20) === 0 || done === total) useStore.setState({ discovery: { active: true, done, total, found } });
    });
    hits.sort((a, b) => a.ms - b.ms);
    let i = 0;
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (i < hits.length) {
          const h = hits[i++];
          try {
            const d = await detectServer(ctx(), h.url);
            if (d.kind === 'portal') continue; // portals are just link pages
            const entry = toServerEntry(d, 'discovered');
            if (have.has(entry.id) || haveUrls.has(serverUrlKey(entry.url))) continue;
            const k = byUrl.get(h.url);
            if (k?.n && (!entry.name || /^(index|h5ai|home|welcome|directory|ftp)/i.test(entry.name) || entry.name === new URL(entry.url).host)) entry.name = k.n;
            entry.latencyMs = h.ms;
            if (!(await hasContent(entry))) continue; // a website, not a media server
            upsert(entry, { scan: false });
            have.add(entry.id);
            haveUrls.add(serverUrlKey(entry.url));
            found++;
            useStore.setState({ discovery: { active: true, done, total, found } });
          } catch {
            /* reachable but not a media server we understand */
          }
        }
      }),
    );
    await db.set('discoveredAt', Date.now());
    await db.set('discoveredCount', total);
    useStore.setState({ discovery: { active: false, done, total, found } });
    if (found) {
      toast(`${found} ${t('newServersFound')}`);
      refresh();
    }
  } finally {
    discovering = false;
    useStore.setState((s) => ({ discovery: s.discovery && { ...s.discovery, active: false } }));
  }
}

export async function removeServer(id: string) {
  const cur = useStore.getState().servers.find((x) => x.id === id);
  if (cur?.admin) {
    // Admin default server: toggle off locally rather than permanently deleting, so user can re-enable anytime
    return toggleServer(id, false);
  }
  useStore.setState((s) => ({
    servers: s.servers.filter((x) => x.id !== id),
    channels: s.channels.filter((c) => c.serverId !== id),
  }));
  items.delete(id);
  await db.del('items:' + id);
  await db.del('channels:' + id);
  await saveServers();
  rebuild();
}

export async function toggleServer(id: string, on: boolean) {
  const s = useStore.getState().servers.find((x) => x.id === id);
  if (!s) return;
  const updated: ServerEntry = { ...s, enabled: on, userDisabled: !on };
  useStore.setState((st) => ({
    servers: st.servers.map((x) => (x.id === id ? updated : x)),
    channels: on ? st.channels : st.channels.filter((c) => c.serverId !== id),
  }));
  await saveServers();
  if (on) await scanServer(updated);
  rebuild();
}

/** Upload an .m3u / .m3u8 file directly from user's phone, TV, or PC. */
export async function addM3uFile(fileName: string, content: string): Promise<number> {
  const cleanTitle = fileName.replace(/\.(m3u8?|txt)$/i, '').trim() || 'My Playlist';
  const fakeUrl = `https://local.zubrotv/${encodeURIComponent(cleanTitle)}.m3u`;
  const id = 'u_' + hashId(fakeUrl + ':' + content.length);
  const parsed = parseM3U(content, 'https://local.zubrotv/', id);
  if (!parsed.length) throw new Error('এই ফাইলে কোনো চ্যানেল পাওয়া যায়নি');
  const entry: ServerEntry = {
    id,
    url: fakeUrl,
    kind: 'm3u',
    name: cleanTitle,
    source: 'user',
    enabled: true,
    reachable: true,
    latencyMs: 1,
    lastScan: Date.now(),
    rawM3u: content,
  };
  const others = useStore.getState().servers.filter((x) => x.id !== id);
  const otherCh = useStore.getState().channels.filter((c) => c.serverId !== id);
  useStore.setState({ servers: [entry, ...others], channels: [...parsed, ...otherCh] });
  await db.set('channels:' + id, parsed);
  await saveServers();
  return parsed.length;
}

export async function rescan(id: string) {
  const s = useStore.getState().servers.find((x) => x.id === id);
  if (s) {
    patchServer(id, { enabled: true });
    await scanServer({ ...s, enabled: true });
    toast(`${s.name}: ${items.get(id)?.length ?? 0} ${t('items')}`);
  }
}

// ── playback helpers ────────────────────────────────────────────────────────
export interface SourceOption {
  server: ServerEntry;
  item: RawItem;
  files: MediaFile[];
  episodes?: Episode[];
  overview?: string;
}

/** Resolve every server that has this title, fastest first. */
export async function resolveTitle(title: Title, onEach?: (o: SourceOption) => void): Promise<SourceOption[]> {
  const servers = new Map(useStore.getState().servers.map((s) => [s.id, s]));
  const srcs = title.sources
    .map((it) => ({ it, s: servers.get(it.serverId) }))
    .filter((x): x is { it: RawItem; s: ServerEntry } => !!x.s && x.s.reachable !== false)
    .sort((a, b) => (a.s.latencyMs ?? 9e9) - (b.s.latencyMs ?? 9e9));
  const out: SourceOption[] = [];
  await Promise.all(
    srcs.map(async ({ it, s }) => {
      try {
        const r = await connectorFor(s.kind)!.resolve(ctx(), s, it);
        if (!r.files.length && !r.episodes?.length) return;
        const o: SourceOption = { server: s, item: it, files: r.files, episodes: r.episodes, overview: r.overview };
        out.push(o);
        onEach?.(o);
      } catch {
        /* server down */
      }
    }),
  );
  return out.sort((a, b) => (a.server.latencyMs ?? 9e9) - (b.server.latencyMs ?? 9e9));
}

export async function freshChannelUrl(c: Channel): Promise<string> {
  const s = useStore.getState().servers.find((x) => x.id === c.serverId);
  const conn = s && connectorFor(s.kind);
  if (!s || !conn?.freshChannelUrl) return c.url;
  try {
    return await conn.freshChannelUrl(ctx(), s, c);
  } catch {
    return c.url;
  }
}

let progressTimer: ReturnType<typeof setTimeout> | null = null;
export function saveProgress(key: string, p: Progress, flush = false) {
  useStore.setState((s) => {
    const nextProg = { ...s.progress, [key]: p };
    return { progress: nextProg, progressByTitle: indexProgressByTitle(nextProg) };
  });
  if (progressTimer) clearTimeout(progressTimer);
  const write = () => {
    progressTimer = null;
    db.set('progress', useStore.getState().progress);
    scheduleRebuild(100);
  };
  if (flush) write();
  else progressTimer = setTimeout(write, 1500);
}
