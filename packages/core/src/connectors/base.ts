import type { Ctx } from '../http';
import type { Channel, Episode, MediaFile, RawItem, ScanOptions, ServerEntry, ServerKind } from '../types';

export interface Resolved {
  files: MediaFile[];
  episodes?: Episode[];
  poster?: string;
  overview?: string;
}

export interface Connector {
  kind: ServerKind;
  /** Stream every title the server has. Newest content should come first when possible. */
  scan(ctx: Ctx, server: ServerEntry, opts?: ScanOptions): AsyncGenerator<RawItem>;
  /** Turn a catalog item into playable files / episodes (called when the user opens it). */
  resolve(ctx: Ctx, server: ServerEntry, item: RawItem): Promise<Resolved>;
  /** Live TV servers only. */
  channels?(ctx: Ctx, server: ServerEntry): Promise<Channel[]>;
  /** Live TV stream URLs often carry short-lived tokens — fetch a fresh one at play time. */
  freshChannelUrl?(ctx: Ctx, server: ServerEntry, channel: Channel): Promise<string>;
}

export function fileFormat(url: string): MediaFile['format'] {
  if (/\.m3u8(\?|$)|\/index\.m3u8/i.test(url)) return 'hls';
  if (/\.mpd(\?|$)/i.test(url)) return 'dash';
  return 'file';
}
