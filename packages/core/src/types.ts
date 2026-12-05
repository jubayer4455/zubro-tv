/** Kinds of servers Janala understands. See docs/server-research.md */
export type ServerKind =
  | 'h5ai'       // h5ai directory listing (DhakaFlix, Discovery CDS)
  | 'autoindex'  // plain Apache / nginx / lighttpd "Index of /"
  | 'emby'       // Emby media server
  | 'jellyfin'   // Jellyfin media server
  | 'livetv'     // Flussonic LiveTV panel with /api/channels
  | 'm3u'        // any IPTV .m3u / .m3u8 playlist
  | 'cms'        // PHP movie CMS (CinePlex, BAS PLAY, ...)
  | 'flixhub'    // FlixHub-style Laravel streaming site
  | 'softin'     // "Softin Technology" FTP CMS (ICC)
  | 'portal';    // a page that only links to other servers

export type MediaType = 'movie' | 'series';

export interface ServerEntry {
  /** stable id = hash of normalised base url */
  id: string;
  /** base URL, e.g. http://172.16.50.14/ */
  url: string;
  kind: ServerKind;
  name: string;
  /** optional sub-paths to index (for h5ai/autoindex); empty = whole server */
  roots?: string[];
  /** personal credentials / session — NEVER sent to the community directory */
  secret?: { session?: string; username?: string; password?: string; token?: string; userId?: string };
  /** set by the app */
  reachable?: boolean;
  latencyMs?: number;
  lastScan?: number;
  source?: 'user' | 'directory' | 'discovered';
  enabled?: boolean;
  /** Managed from the ZUBRO TV owner admin panel (/admin) */
  admin?: boolean;
  /** User explicitly toggled off an admin/default server locally */
  userDisabled?: boolean;
  /** Inline M3U text uploaded directly from the user's device */
  rawM3u?: string;
}

export interface MediaFile {
  url: string;
  name: string;
  size?: number;
  quality?: string;
  /** hls | file | dash | web (only playable inside the site's own web player) */
  format?: 'hls' | 'file' | 'dash' | 'web';
  /** subtitle files found next to the video (.srt / .vtt / .ass) */
  subs?: { url: string; label: string }[];
}

/** One title as seen on ONE server. The catalog merges these across servers. */
export interface RawItem {
  serverId: string;
  /** unique within the server (path, id, slug ...) */
  ref: string;
  title: string;
  year?: number;
  type: MediaType;
  /** canonical categories, see categorize() */
  categories: string[];
  poster?: string;
  /** cheap guesses tried in order when `poster` is missing (e.g. DhakaFlix a_AL_.jpg) */
  posterCandidates?: string[];
  /** epoch ms when this title appeared on the server */
  addedAt?: number;
  quality?: string;
  tags?: string[];
  /** popularity signal from the server itself (hits / views) */
  hits?: number;
  /** files if already known (otherwise resolved lazily) */
  files?: MediaFile[];
}

export interface Episode {
  season: number;
  episode: number;
  title: string;
  files: MediaFile[];
}

export interface Channel {
  id: string;
  serverId: string;
  name: string;
  logo?: string;
  category?: string;
  url: string;
  ua?: string;
}

export interface DirEntry {
  name: string;
  /** absolute URL */
  url: string;
  isDir: boolean;
  size?: number;
  mtime?: number;
}

export interface ScanOptions {
  /** stop after this many items (safety) */
  maxItems?: number;
  /** maximum directory depth for directory servers */
  maxDepth?: number;
  /** parallel requests per server */
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (p: { server: string; done: number; queued: number; items: number }) => void;
}
