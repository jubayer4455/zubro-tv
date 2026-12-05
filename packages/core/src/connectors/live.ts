/**
 * Live TV:
 *  - `livetv`: Flussonic "LiveTV" panel (10.99.99.99, REDFORCE 172.20.5.50) → GET /api/channels
 *       [{ id, name, logo, category, url: "http://host:8282/ID/index.m3u8?session=..." }]
 *  - `m3u`   : any IPTV playlist (#EXTM3U)
 */
import { getJson, getText, type Ctx } from '../http';
import { origin, resolve as resolveUrl } from '../net';
import type { Channel, ServerEntry } from '../types';
import type { Connector } from './base';

interface PanelChannel {
  id?: string;
  name?: string;
  title?: string;
  logo?: string;
  category?: string;
  group?: string;
  url?: string;
  stream?: string;
}

async function panelChannels(ctx: Ctx, server: ServerEntry): Promise<Channel[]> {
  const data = await getJson<PanelChannel[] | { channels?: PanelChannel[]; data?: PanelChannel[] }>(ctx, resolveUrl(origin(server.url), 'api/channels'));
  const arr = Array.isArray(data) ? data : data.channels ?? data.data ?? [];
  return arr
    .filter((c) => (c.url || c.stream) && (c.name || c.title))
    .slice(0, 2000)
    .map((c) => ({
      id: String(c.id ?? c.name),
      serverId: server.id,
      name: String(c.name ?? c.title).trim(),
      logo: c.logo ? resolveUrl(server.url, c.logo) : undefined,
      category: c.category ?? c.group,
      url: resolveUrl(server.url, String(c.url ?? c.stream)),
    }));
}

export const livetv: Connector = {
  kind: 'livetv',
  async *scan() {
    /* live servers have no VOD catalog */
  },
  resolve: async () => ({ files: [] }),
  channels: panelChannels,
  async freshChannelUrl(ctx, server, channel) {
    // session tokens expire within minutes → always ask the panel again
    const list = await panelChannels(ctx, server);
    return list.find((c) => c.id === channel.id)?.url ?? channel.url;
  },
};

export function parseM3U(text: string, base: string, serverId: string): Channel[] {
  const lines = text.split(/\r?\n/);
  const out: Channel[] = [];
  let pending: Partial<Channel> | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const name = line.slice(line.lastIndexOf(',') + 1).trim();
      const logo = line.match(/tvg-logo="([^"]*)"/)?.[1];
      const group = line.match(/group-title="([^"]*)"/)?.[1];
      const id = line.match(/tvg-id="([^"]*)"/)?.[1];
      const ua = line.match(/http-user-agent="([^"]*)"/)?.[1];
      pending = { name, logo: logo || undefined, category: group || undefined, id: id || name, ua: ua || undefined };
    } else if (line.startsWith('#EXTVLCOPT:http-user-agent=') && pending) {
      pending.ua = line.slice('#EXTVLCOPT:http-user-agent='.length).trim() || pending.ua;
    } else if (!line.startsWith('#') && pending) {
      try {
        const url = new URL(line, base).toString();
        out.push({ id: String(pending.id), serverId, name: pending.name || url, logo: pending.logo, category: pending.category, url, ua: pending.ua });
      } catch {
        /* skip bad line */
      }
      pending = null;
    }
    if (out.length >= 5000) break;
  }
  return out;
}

export const m3u: Connector = {
  kind: 'm3u',
  async *scan() {},
  resolve: async () => ({ files: [] }),
  async channels(ctx, server) {
    const res = await getText(ctx, server.url);
    return parseM3U(res.text, res.url || server.url, server.id);
  },
};
