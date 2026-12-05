/**
 * The library the app keeps on this PC (/store → library folder), read back for the Stremio addon:
 * servers + every server's titles + movie details, merged into one catalog, and resolved to
 * playable files on demand with the same connectors the app uses.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildCatalog,
  connectorFor,
  isLiveKind,
  type Ctx,
  type HttpClient,
  type Meta,
  type RawItem,
  type ServerEntry,
  type StreamSource,
  type Title,
} from '../../../packages/core/src/index';

export interface Library {
  servers: ServerEntry[];
  catalog: Title[];
  stamp: number;
}

const read = <T>(dir: string, key: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(join(dir, key.replace(/:/g, '~') + '.json'), 'utf8')) as T;
  } catch {
    return undefined;
  }
};

let cached: Library | null = null;
/** Rebuilt only when something in the library folder changed. */
export function loadLibrary(dir: string): Library {
  let stamp = 0;
  try {
    for (const f of readdirSync(dir)) stamp = Math.max(stamp, statSync(join(dir, f)).mtimeMs);
  } catch {
    /* empty */
  }
  if (cached && cached.stamp === stamp) return cached;
  const servers = (read<ServerEntry[]>(dir, 'servers') ?? []).filter((s) => s.enabled !== false && !isLiveKind(s.kind));
  const items: RawItem[] = [];
  for (const s of servers) items.push(...(read<RawItem[]>(dir, 'items:' + s.id) ?? []));
  const metas = new Map(read<[string, Meta][]>(dir, 'metas') ?? []);
  cached = { servers, catalog: buildCatalog(items, metas), stamp };
  return cached;
}

const resolved = new Map<string, { at: number; out: StreamSource[] }>();
/** Playable files for a title from every server that has it (fastest first), cached 20 min. */
export async function resolveForAddon(lib: Library, t: Title, http: HttpClient): Promise<StreamSource[]> {
  const hit = resolved.get(t.key);
  if (hit && Date.now() - hit.at < 20 * 60_000) return hit.out;
  const ctx: Ctx = { http };
  const byId = new Map(lib.servers.map((s) => [s.id, s]));
  const jobs = t.sources
    .map((it) => ({ it, s: byId.get(it.serverId) }))
    .filter((x): x is { it: RawItem; s: ServerEntry } => !!x.s)
    .sort((a, b) => (a.s.latencyMs ?? 9e9) - (b.s.latencyMs ?? 9e9))
    .slice(0, 6);
  const out: StreamSource[] = [];
  await Promise.all(
    jobs.map(async ({ it, s }) => {
      try {
        const r = await connectorFor(s.kind)!.resolve(ctx, s, it);
        if (r.files.length || r.episodes?.length) out.push({ serverName: s.name, files: r.files, episodes: r.episodes });
      } catch {
        /* server offline */
      }
    }),
  );
  resolved.set(t.key, { at: Date.now(), out });
  return out;
}
