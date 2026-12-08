/**
 * Shared crawler for directory-style servers (h5ai, Apache/nginx autoindex).
 * It walks category → year/letter folders → title folders, newest folders first,
 * and never descends into a title folder during a scan (that happens lazily in resolve()).
 */
import type { Ctx } from '../http';
import { pool } from '../http';
import { baseName, decodeName, IMAGE_EXT, resolve as resolveUrl, VIDEO_EXT } from '../net';
import { categorize, isGroupingFolder, isJunkFolder, looksLikeSeriesContainer, parseName } from '../parse';
import type { DirEntry, Episode, MediaFile, RawItem, ScanOptions, ServerEntry } from '../types';
import { fileFormat, type Resolved } from './base';

export type Lister = (ctx: Ctx, dirUrl: string) => Promise<DirEntry[]>;

interface Job {
  url: string;
  depth: number;
  trail: string[]; // folder names from root, for categorisation
}

const POSTER_NAMES = ['a_AL_.jpg', 'poster.jpg', 'folder.jpg', 'cover.jpg'];

function isTitleFolder(name: string): boolean {
  if (isGroupingFolder(name)) return false;
  // Category folders ("English Movies (1080p)", "KOREAN TV & WEB Series") have no year;
  // title folders almost always carry one ("Jailer 2 (2026)", "18 Again (TV Series 2020)").
  // Year-less titles are still found: we descend into them and group their files.
  return /(?:^|[^0-9])(19|20)\d{2}(?:[^0-9]|$)/.test(name);
}

export async function* walkDirectory(
  ctx: Ctx,
  server: ServerEntry,
  list: Lister,
  opts: ScanOptions = {},
): AsyncGenerator<RawItem> {
  const maxDepth = opts.maxDepth ?? 5;
  const maxItems = opts.maxItems ?? 50000;
  const concurrency = opts.concurrency ?? 4;
  const roots = server.roots?.length ? server.roots.map((r) => resolveUrl(server.url, r)) : [server.url];

  const seriesQueue: Job[] = [];
  const otherQueue: Job[] = [];
  const enqueue = (job: Job) => {
    if (looksLikeSeriesContainer(job.trail.join(' / '))) seriesQueue.push(job);
    else otherQueue.push(job);
  };
  for (const url of roots) enqueue({ url, depth: 0, trail: [baseName(url)] });

  const seen = new Set<string>();
  let emitted = 0;
  let movieEmitted = 0;
  let done = 0;
  const buffer: RawItem[] = [];
  // When maxItems is capped (e.g. LITE Android TV), reserve 40% capacity for Series folders whenever Series folders exist
  const seriesReserve = maxItems < 20000 ? Math.floor(maxItems * 0.4) : 0;
  const movieSoftCap = maxItems - seriesReserve;
  const batchSize = Math.max(concurrency * 3, 8);

  while ((seriesQueue.length || otherQueue.length) && emitted < maxItems && !opts.signal?.aborted) {
    const batch: Job[] = [];
    const moviesAtSoftCap = seriesReserve > 0 && movieEmitted >= movieSoftCap && seriesQueue.length > 0;
    if (moviesAtSoftCap) {
      while (batch.length < batchSize && seriesQueue.length) batch.push(seriesQueue.shift()!);
    } else if (otherQueue.length && otherQueue[0].depth <= 1 && !seriesQueue.length) {
      // Expand root / top-level disk directories quickly so all Movie & Series roots are discovered first
      while (batch.length < Math.max(batchSize, 16) && otherQueue.length && otherQueue[0].depth <= 1) {
        batch.push(otherQueue.shift()!);
      }
    } else {
      // Interleave Series folders and Movie/other folders 1-for-1 so Series populate immediately
      while (batch.length < batchSize && (seriesQueue.length || otherQueue.length)) {
        if (seriesQueue.length) batch.push(seriesQueue.shift()!);
        if (batch.length < batchSize && otherQueue.length) batch.push(otherQueue.shift()!);
      }
    }

    await pool(
      batch,
      concurrency,
      async (job) => {
        if (seen.has(job.url)) return;
        seen.add(job.url);
        const entries = await list(ctx, job.url);
        done++;
        const trailText = job.trail.join(' / ');
        const seriesContext = looksLikeSeriesContainer(trailText);

        // newest first so "Just added" fills up quickly
        entries.sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0));

        const looseEpisodes = new Map<string, { item: RawItem; files: MediaFile[] }>();
        for (const e of entries) {
          if (e.isDir) {
            if (isJunkFolder(e.name)) continue;
            if (job.depth < maxDepth && !isTitleFolder(e.name)) {
              enqueue({ url: e.url, depth: job.depth + 1, trail: [...job.trail, e.name] });
              continue;
            }
            const p = parseName(e.name);
            const type = p.isSeries || seriesContext ? 'series' : 'movie';
            buffer.push({
              serverId: server.id,
              ref: e.url,
              title: p.title,
              year: p.year,
              type,
              categories: categorize(trailText, e.name),
              addedAt: e.mtime,
              quality: p.quality,
              tags: p.tags,
              posterCandidates: POSTER_NAMES.map((n) => resolveUrl(e.url, n)),
            });
          } else if (VIDEO_EXT.test(e.name)) {
            const p = parseName(e.name);
            const file: MediaFile = { url: e.url, name: e.name, size: e.size, quality: p.quality, format: fileFormat(e.url) };
            if (p.episode !== undefined || seriesContext) {
              const k = p.title.toLowerCase();
              const g = looseEpisodes.get(k);
              if (g) g.files.push(file);
              else
                looseEpisodes.set(k, {
                  files: [file],
                  item: {
                    serverId: server.id,
                    ref: job.url + '#' + encodeURIComponent(p.title),
                    title: p.title,
                    year: p.year,
                    type: 'series',
                    categories: categorize(trailText, e.name),
                    addedAt: e.mtime,
                    quality: p.quality,
                    tags: p.tags,
                  },
                });
            } else {
              buffer.push({
                serverId: server.id,
                ref: e.url,
                title: p.title,
                year: p.year,
                type: 'movie',
                categories: categorize(trailText, e.name),
                addedAt: e.mtime,
                quality: p.quality,
                tags: p.tags,
                files: [file],
              });
            }
          }
        }
        for (const g of looseEpisodes.values()) buffer.push({ ...g.item, files: g.files });
        opts.onProgress?.({
          server: server.name,
          done,
          queued: seriesQueue.length + otherQueue.length,
          items: emitted + buffer.length,
        });
      },
      opts.signal,
    );

    // Yield Series items first when buffer has both, and respect movieSoftCap while Series folders remain queued
    const deferredMovies: RawItem[] = [];
    while (buffer.length && emitted < maxItems) {
      const it = buffer.shift()!;
      if (it.type === 'movie' && seriesReserve > 0 && movieEmitted >= movieSoftCap && seriesQueue.length > 0) {
        deferredMovies.push(it);
        continue;
      }
      emitted++;
      if (it.type === 'movie') movieEmitted++;
      yield it;
    }
    // If Series queue finished with spare capacity under maxItems, release any deferred movies
    if (!seriesQueue.length && deferredMovies.length) {
      while (deferredMovies.length && emitted < maxItems) {
        emitted++;
        movieEmitted++;
        yield deferredMovies.shift()!;
      }
    }
    buffer.length = 0;
  }
}

const SUB_EXT = /\.(srt|vtt|ass|ssa)$/i;
const LANGS: [RegExp, string][] = [
  [/\b(eng?|english)\b/i, 'English'],
  [/\b(ben|bn|bangla|bengali)\b/i, 'বাংলা'],
  [/\b(hin?|hindi)\b/i, 'Hindi'],
  [/\b(ara?|arabic)\b/i, 'Arabic'],
  [/\b(spa|es|spanish)\b/i, 'Spanish'],
];

/** Attach .srt/.vtt files that sit next to the videos (matched by name, or all if one video). */
export function attachSubs(videos: MediaFile[], entries: DirEntry[]) {
  const subs = entries.filter((e) => !e.isDir && SUB_EXT.test(e.name));
  if (!subs.length) return;
  const stem = (n: string) => n.replace(/\.[^.]+$/, '').toLowerCase();
  for (const v of videos) {
    const vs = stem(v.name);
    const mine = subs.filter((s) => stem(s.name).startsWith(vs) || videos.length === 1);
    if (!mine.length) continue;
    v.subs = mine.map((s) => {
      const rest = stem(s.name).slice(stem(s.name).startsWith(vs) ? vs.length : 0);
      const lang = LANGS.find(([re]) => re.test(rest || s.name))?.[1];
      return { url: s.url, label: lang ?? (decodeName(s.name).replace(SUB_EXT, '').slice(-24) || 'Subtitle') };
    });
  }
}

/** Open a title folder: files, seasons/episodes and a poster. */
export async function resolveDirectoryItem(ctx: Ctx, item: RawItem, list: Lister): Promise<Resolved> {
  if (item.files?.length) return { files: item.files };
  const folder = item.ref.split('#')[0];
  const entries = await list(ctx, folder);
  const files: MediaFile[] = [];
  let poster: string | undefined;
  const seasonDirs: DirEntry[] = [];
  for (const e of entries) {
    if (e.isDir) {
      if (/season|^s\d{1,2}$|\bS\d{1,2}\b|part|volume/i.test(e.name) || item.type === 'series') seasonDirs.push(e);
    } else if (VIDEO_EXT.test(e.name)) {
      files.push({ url: e.url, name: e.name, size: e.size, quality: parseName(e.name).quality, format: fileFormat(e.url) });
    } else if (IMAGE_EXT.test(e.name)) {
      const n = e.name.toLowerCase();
      if (!poster || /a_al_|poster|folder|cover/.test(n)) poster = e.url;
    }
  }

  const episodes: Episode[] = [];
  const addEp = (f: MediaFile, fallbackSeason: number) => {
    const p = parseName(f.name);
    episodes.push({ season: p.season ?? fallbackSeason, episode: p.episode ?? episodes.length + 1, title: p.title, files: [f] });
  };
  if (item.type === 'series') {
    for (const f of files) addEp(f, 1);
    for (const d of seasonDirs) {
      const sNum = parseName(d.name).season ?? (Number(d.name.match(/\d+/)?.[0]) || 1);
      try {
        const sub = await list(ctx, d.url);
        for (const e of sub) if (!e.isDir && VIDEO_EXT.test(e.name)) addEp({ url: e.url, name: e.name, size: e.size, format: fileFormat(e.url) }, sNum);
        attachSubs(
          episodes.filter((x) => x.season === sNum).flatMap((x) => x.files),
          sub,
        );
      } catch {
        /* skip broken season */
      }
    }
    episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
  }
  attachSubs(files, entries);
  files.sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
  return { files: item.type === 'series' ? [] : files, episodes: episodes.length ? episodes : undefined, poster };
}

export function entryName(url: string): string {
  return decodeName(baseName(url));
}
