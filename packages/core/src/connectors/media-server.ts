/**
 * Emby & Jellyfin. Both share the same REST API; Emby prefixes paths with /emby.
 * Public servers on BDIX usually allow a guest user; otherwise the user enters a
 * username/password once (stored only on their device).
 */
import { getJson, type Ctx } from '../http';
import { origin } from '../net';
import type { Episode, RawItem, ServerEntry } from '../types';
import { categorize } from '../parse';
import type { Connector } from './base';

const CLIENT = 'MediaBrowser Client="ZubroTV", Device="ZubroTV", DeviceId="zubrotv", Version="1.0.0"';

function apiBase(server: ServerEntry) {
  return origin(server.url) + (server.kind === 'emby' ? 'emby/' : '');
}

function authHeaders(server: ServerEntry): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json', 'X-Emby-Authorization': CLIENT };
  if (server.secret?.token) {
    h['X-Emby-Token'] = server.secret.token;
    h['X-Emby-Authorization'] = CLIENT + `, Token="${server.secret.token}"`;
  }
  return h;
}

/** Log in once (guest or real account) and store token + userId inside server.secret. */
export async function mediaServerLogin(ctx: Ctx, server: ServerEntry): Promise<void> {
  if (server.secret?.token && server.secret.userId) return;
  const base = apiBase(server);
  const tryLogin = async (Username: string, Pw: string) => {
    const res = await ctx.http({
      url: base + 'Users/AuthenticateByName',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Emby-Authorization': CLIENT },
      body: JSON.stringify({ Username, Pw, Password: Pw }),
    });
    if (res.status >= 400) throw new Error('login failed');
    const j = JSON.parse(res.text) as { AccessToken: string; User: { Id: string } };
    server.secret = { ...server.secret, token: j.AccessToken, userId: j.User.Id };
  };
  if (server.secret?.username) return tryLogin(server.secret.username, server.secret.password ?? '');
  // public user list → first user without password (common "guest" setup)
  const users = await getJson<{ Name: string; HasPassword: boolean }[]>(ctx, base + 'Users/Public', { headers: { 'X-Emby-Authorization': CLIENT } });
  const guest = users.find((u) => !u.HasPassword);
  if (!guest) throw new Error('This server needs a username and password');
  await tryLogin(guest.Name, '');
}

interface MBItem {
  Id: string;
  Name: string;
  ProductionYear?: number;
  Type: 'Movie' | 'Series' | 'Episode';
  DateCreated?: string;
  Genres?: string[];
  CommunityRating?: number;
  ImageTags?: { Primary?: string };
  Path?: string;
}

export const mediaServer = (kind: 'emby' | 'jellyfin'): Connector => ({
  kind,
  async *scan(ctx, server, opts = {}) {
    await mediaServerLogin(ctx, server);
    const base = apiBase(server);
    const limit = 200;
    const max = opts.maxItems ?? 50000;
    for (let start = 0; start < max; start += limit) {
      if (opts.signal?.aborted) return;
      const q = new URLSearchParams({
        IncludeItemTypes: 'Movie,Series',
        Recursive: 'true',
        SortBy: 'DateCreated',
        SortOrder: 'Descending',
        Fields: 'ProductionYear,DateCreated,Genres,Path',
        StartIndex: String(start),
        Limit: String(limit),
      });
      const page = await getJson<{ Items: MBItem[]; TotalRecordCount: number }>(ctx, `${base}Users/${server.secret!.userId}/Items?${q}`, {
        headers: authHeaders(server),
      });
      for (const it of page.Items) {
        const item: RawItem = {
          serverId: server.id,
          ref: it.Id,
          title: it.Name,
          year: it.ProductionYear,
          type: it.Type === 'Series' ? 'series' : 'movie',
          categories: categorize(it.Path, (it.Genres ?? []).join(' ')),
          addedAt: it.DateCreated ? Date.parse(it.DateCreated) : undefined,
          poster: it.ImageTags?.Primary ? `${base}Items/${it.Id}/Images/Primary?maxWidth=400&tag=${it.ImageTags.Primary}` : undefined,
        };
        yield item;
      }
      opts.onProgress?.({ server: server.name, done: start + page.Items.length, queued: 0, items: start + page.Items.length });
      if (start + limit >= page.TotalRecordCount) return;
    }
  },
  async resolve(ctx, server, item) {
    await mediaServerLogin(ctx, server);
    const base = apiBase(server);
    const token = server.secret!.token!;
    const stream = (id: string) => `${base}Videos/${id}/stream?static=true&api_key=${encodeURIComponent(token)}`;
    if (item.type === 'movie') return { files: [{ url: stream(item.ref), name: item.title, format: 'file' }] };
    const eps = await getJson<{ Items: (MBItem & { ParentIndexNumber?: number; IndexNumber?: number })[] }>(
      ctx,
      `${base}Shows/${item.ref}/Episodes?UserId=${server.secret!.userId}&Fields=Path`,
      { headers: authHeaders(server) },
    );
    const episodes: Episode[] = eps.Items.map((e, i) => ({
      season: e.ParentIndexNumber ?? 1,
      episode: e.IndexNumber ?? i + 1,
      title: e.Name,
      files: [{ url: stream(e.Id), name: e.Name, format: 'file' }],
    }));
    return { files: [], episodes };
  },
});
