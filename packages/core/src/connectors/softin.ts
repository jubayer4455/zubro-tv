/**
 * "Softin Technology" FTP CMS (ICC 10.16.100.244).
 *   dashboard.php?session=S&category=N    → cards <a href="player.php?session=S&play=ID"><img src="files/x.jpg" alt="Title">
 *   player.php?session=S&play=ID          → direct file URL (http://10.16.100.213/.../Movie.mp4)
 * The session is personal: it is read from the pasted link or obtained by opening the
 * site from the ISP's network, stored only on the device, and never shared.
 */
import { getText, pool, type Ctx } from '../http';
import { anchors, firstImg, mediaUrls } from '../html';
import { extractSession, origin } from '../net';
import { categorize, parseName } from '../parse';
import type { Episode, RawItem, ServerEntry } from '../types';
import { fileFormat, type Connector } from './base';

async function ensureSession(ctx: Ctx, server: ServerEntry): Promise<string> {
  if (server.secret?.session) return server.secret.session;
  const res = await ctx.http({ url: origin(server.url) });
  const s = extractSession(res.url) ?? res.text.match(/[?&]session=([A-Za-z0-9]{16,128})/)?.[1];
  if (!s) throw new Error('This server only works for its own ISP customers. Open it once in a browser and paste the full link (with session=...)');
  server.secret = { ...server.secret, session: s };
  return s;
}

export const softin: Connector = {
  kind: 'softin',
  async *scan(ctx, server, opts = {}) {
    const session = await ensureSession(ctx, server);
    const base = origin(server.url);
    const dash = await getText(ctx, `${base}dashboard.php?session=${session}&category=0`);
    const cats = new Map<string, string>();
    for (const a of anchors(dash.text, base)) {
      const m = a.href.match(/[?&]category=(\d+)/);
      if (m && m[1] !== '0') cats.set(m[1], a.text.replace(/[\d,]+$/, '').trim());
    }
    const max = opts.maxItems ?? 50000;
    const seen = new Set<string>();
    const out: RawItem[] = [];
    const take = (html: string, label: string) => {
      let fresh = 0;
      for (const a of anchors(html, base)) {
        const m = a.href.match(/player\.php\?[^#]*play=(\d+)/);
        if (!m || seen.has(m[1]) || seen.size >= max) continue;
        const img = firstImg(a.inner, base);
        const title = img.alt || a.text;
        if (!title) continue;
        seen.add(m[1]);
        fresh++;
        const p = parseName(title);
        out.push({
          serverId: server.id,
          ref: m[1],
          title: p.title || title,
          year: p.year,
          type: p.isSeries || /serial|tv show|wwe|award/i.test(label) ? 'series' : 'movie',
          categories: categorize(label, title),
          poster: img.src,
          quality: p.quality,
          tags: p.tags,
        });
      }
      return fresh;
    };
    take(dash.text, 'Latest');
    yield* out.splice(0);
    const skip = /software|games?|e-?books?|anti ?virus|browser|developer|office|utility|^os$/i;
    const list = [...cats.entries()].filter(([, l]) => !skip.test(l));
    await pool(
      list,
      opts.concurrency ?? 3,
      async ([id, label]) => {
        for (let page = 1; page <= 400; page++) {
          if (opts.signal?.aborted || seen.size >= max) return;
          const r = await getText(ctx, `${base}dashboard.php?session=${session}&category=${id}${page > 1 ? `&page=${page}` : ''}`);
          if (!take(r.text, label)) break;
        }
      },
      opts.signal,
    );
    yield* out;
  },

  async resolve(ctx, server, item) {
    const session = await ensureSession(ctx, server);
    const r = await getText(ctx, `${origin(server.url)}player.php?session=${session}&play=${item.ref}`);
    const urls = mediaUrls(r.text);
    if (item.type === 'series' && urls.length > 1) {
      const episodes: Episode[] = urls.map((u, i) => {
        const p = parseName(decodeURIComponent(u.split('/').pop() ?? ''));
        return { season: p.season ?? 1, episode: p.episode ?? i + 1, title: p.title || `Episode ${i + 1}`, files: [{ url: u, name: u.split('/').pop() ?? '', format: fileFormat(u) }] };
      });
      return { files: [], episodes };
    }
    return { files: urls.map((u) => ({ url: u, name: decodeURIComponent(u.split('/').pop() ?? item.title), format: fileFormat(u) })) };
  },
};
