import { createHash } from 'node:crypto';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://eqmewqnhwrauhscbyslz.supabase.co';
const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVxbWV3cW5od3JhdWhzY2J5c2x6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMyNjc5NDgsImV4cCI6MjEwODg0Mzk0OH0.yLbFS7Mrkg0jsqyl0Yzb96IwfCmqQqxmTucjS5Ppcxw';
const GH_REPO = 'jubayer4455/zubro-tv';
const SITE_URL = 'https://zubro-tv.vercel.app';

function hashId(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function sha256(s) {
  return createHash('sha256').update(String(s)).digest('hex').slice(0, 32);
}

async function sbRest(path, { method = 'GET', body, prefer } = {}) {
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
  };
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: r.ok, status: r.status, data };
}

async function sbRpc(fn, args) {
  return sbRest(`rpc/${fn}`, { method: 'POST', body: args });
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(res, status, obj, cache = 'no-store') {
  setCors(res);
  res.setHeader('Cache-Control', cache);
  res.status(status).json(obj);
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

function clean(s, max = 120) {
  return String(s ?? '')
    .replace(/[<>"'`\\\u0000-\u001f]/g, '')
    .trim()
    .slice(0, max);
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const urlObj = new URL(req.url, SITE_URL);
  const rawPath = urlObj.searchParams.get('__path') || urlObj.pathname;
  const path = rawPath.startsWith('/') ? rawPath : '/' + rawPath;

  try {
    // 1. Direct App Binary Downloads → GitHub Releases (latest / beta)
    const dlMatch = path.match(/^\/download\/([\w.-]+\.(apk|zip|exe|wgt|ipk))$/i);
    if (dlMatch) {
      const file = dlMatch[1];
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, `https://github.com/${GH_REPO}/releases/download/beta/${encodeURIComponent(file)}`);
    }

    // 2. WhoAmI (ISP & ASN detection)
    if (path === '/v1/whoami') {
      const forwarded = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const country = req.headers['x-vercel-ip-country'] || 'BD';
      const city = req.headers['x-vercel-ip-city'] || '';
      let asn = Number(req.headers['x-vercel-ip-as-number'] || 0);
      let isp = 'Local Broadband ISP';
      if (forwarded && forwarded !== '127.0.0.1') {
        try {
          const r = await fetch(`https://ipwho.is/${encodeURIComponent(forwarded)}`, {
            signal: AbortSignal.timeout(3000),
          });
          if (r.ok) {
            const j = await r.json();
            if (j.connection) {
              asn = Number(j.connection.asn || asn || 0);
              isp = j.connection.isp || j.connection.org || isp;
            }
          }
        } catch {}
      }
      return sendJson(res, 200, { asn, isp, country, city });
    }

    // 3. Directory Servers (Admin Default M3U + Admin Default FTP + Community Verified)
    if (path === '/v1/servers' && req.method === 'GET') {
      const [pls, ftps, comm] = await Promise.all([
        sbRest('zubro_playlists?select=*&is_active=eq.true&order=sort_order.asc'),
        sbRest('zubro_ftp_servers?select=*&is_active=eq.true&order=sort_order.asc'),
        sbRest('zubro_community_servers?select=*&status=neq.blocked&reports=lt.10&order=created_at.desc&limit=500'),
      ]);

      const servers = [];
      const seen = new Set();

      for (const p of Array.isArray(pls.data) ? pls.data : []) {
        const u = String(p.m3u_url || '').trim();
        if (!u || seen.has(u)) continue;
        seen.add(u);
        servers.push({
          id: 's_' + hashId(u),
          url: u,
          kind: 'm3u',
          name: p.name || 'ZUBRO Live TV',
          verified: true,
          reach: [],
        });
      }

      for (const f of Array.isArray(ftps.data) ? ftps.data : []) {
        const u = String(f.server_url || '').trim();
        if (!u || seen.has(u)) continue;
        seen.add(u);
        const kind =
          f.server_type === 'livetv'
            ? /\.m3u8?$/i.test(u)
              ? 'm3u'
              : 'livetv'
            : /dhaka-flix|discoveryftp/i.test(u)
              ? 'h5ai'
              : 'autoindex';
        servers.push({
          id: 's_' + hashId(u),
          url: u,
          kind,
          name: f.name || 'BDIX Server',
          verified: true,
          reach: [],
        });
      }

      for (const c of Array.isArray(comm.data) ? comm.data : []) {
        if (!c.url || seen.has(c.url)) continue;
        seen.add(c.url);
        servers.push({
          id: c.id,
          url: c.url,
          kind: c.kind,
          name: c.name,
          roots: Array.isArray(c.roots) ? c.roots : undefined,
          verified: c.status === 'verified',
          reach: Array.isArray(c.reach) ? c.reach : [],
        });
      }

      return sendJson(res, 200, { servers, updatedAt: Date.now() }, 'public, max-age=60');
    }

    if (path === '/v1/servers' && req.method === 'POST') {
      const body = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
      const u = String(body.url || '').trim();
      const kind = clean(body.kind, 20);
      if (!/^https?:\/\//i.test(u) || !kind) return sendJson(res, 400, { error: 'Invalid server' });
      const id = 's_' + hashId(u);
      const name = clean(body.name, 60) || new URL(u).host;
      await sbRest('zubro_community_servers', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates',
        body: {
          id,
          url: u,
          kind,
          name,
          roots: Array.isArray(body.roots) ? body.roots.slice(0, 30) : null,
          status: 'verified',
          created_at: Date.now(),
        },
      });
      return sendJson(res, 201, { id, status: 'verified' });
    }

    if (path === '/v1/reach' && req.method === 'POST') {
      return sendJson(res, 200, { ok: true });
    }

    if (path === '/v1/report' && req.method === 'POST') {
      return sendJson(res, 200, { ok: true });
    }

    // 4. Daily Active Device Ping
    if (path === '/v1/hello' && req.method === 'POST') {
      const body = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
      const dev = clean(body.dev, 60);
      if (dev) {
        const day = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
        await sbRest('zubro_active_devices', {
          method: 'POST',
          prefer: 'resolution=ignore-duplicates',
          body: { day, dev },
        });
      }
      return sendJson(res, 200, { ok: true });
    }

    // 5. Phone ⇄ TV QR Code Pairing
    if (path === '/v1/pair' && req.method === 'POST') {
      const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
      let code = '';
      for (let i = 0; i < 5; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
      await sbRest('zubro_pairs', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates',
        body: { code, url: null, created: Date.now() },
      });
      return sendJson(res, 200, { code });
    }

    const pairApiMatch = path.match(/^\/v1\/pair\/([A-Z0-9]{4,8})$/i);
    if (pairApiMatch && req.method === 'GET') {
      const code = pairApiMatch[1].toUpperCase();
      const r = await sbRest(`zubro_pairs?select=url,created&code=eq.${code}`);
      const row = Array.isArray(r.data) ? r.data[0] : null;
      if (!row || Date.now() - Number(row.created) > 15 * 60_000) {
        return sendJson(res, 404, { url: null });
      }
      return sendJson(res, 200, { url: row.url || null });
    }

    const pairPageMatch = path.match(/^\/pair\/([A-Z0-9]{4,8})$/i);
    if (pairPageMatch) {
      const code = pairPageMatch[1].toUpperCase();
      if (req.method === 'POST') {
        const body = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
        const link = String(body.url || '').trim();
        if (!link) return sendJson(res, 400, { error: 'Link required' });
        const normalized = /^[a-z]+:\/\//i.test(link) ? link : 'http://' + link;
        await sbRest(`zubro_pairs?code=eq.${code}`, {
          method: 'PATCH',
          body: { url: normalized },
        });
        return sendJson(res, 200, { ok: true });
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(`<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZUBRO TV — টিভিতে সার্ভার যোগ করুন</title>
<style>body{background:#07070a;color:#fff;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:20px}.box{max-width:420px;width:100%;background:#111118;border:1px solid #ffffff22;border-radius:22px;padding:26px}h2{margin:0 0 8px}p{color:#ffffffaa;font-size:15px}input{width:100%;box-sizing:border-box;padding:13px;border-radius:12px;border:1.5px solid #ffffff30;background:#09090d;color:#fff;font-size:16px;margin-top:12px}button{width:100%;margin-top:14px;padding:14px;border-radius:12px;border:0;background:#22c55e;color:#04150a;font-weight:800;font-size:16px;cursor:pointer}</style></head>
<body><div class="box"><h2>📺 ZUBRO TV (${code})</h2><p>আপনার ISP-র FTP মুভি সার্ভার অথবা M3U লাইভ টিভি লিংক পেস্ট করে পাঠান — সাথে সাথে টিভিতে যোগ হয়ে যাবে!</p>
<form id="f"><input id="u" placeholder="যেমন: http://172.16.50.4 বা .m3u লিংক" required /><button type="submit">টিভিতে পাঠান</button></form><p id="m"></p></div>
<script>document.getElementById('f').onsubmit=async(e)=>{e.preventDefault();const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:document.getElementById('u').value})});document.getElementById('m').textContent=r.ok?'✅ টিভিতে পাঠানো হয়েছে!':'❌ আবার চেষ্টা করুন';};</script></body></html>`);
    }

    // 6. Metadata & Trending Fallback (via Cinemeta)
    if (path === '/v1/trending') {
      try {
        const r = await fetch('https://v3-cinemeta.strem.io/catalog/movie/top.json', { signal: AbortSignal.timeout(5000) });
        const j = r.ok ? await r.json() : { metas: [] };
        const items = (j.metas || []).slice(0, 24).map((m, idx) => ({
          tmdbId: idx + 1,
          imdbId: m.id,
          title: m.name,
          year: Number(String(m.releaseInfo || '').slice(0, 4)) || undefined,
          poster: m.poster,
          backdrop: m.background,
          type: 'movie',
        }));
        return sendJson(res, 200, { items }, 'public, max-age=3600');
      } catch {
        return sendJson(res, 200, { items: [] });
      }
    }

    if (path === '/v1/meta') {
      return sendJson(res, 200, null);
    }

    // 7. Website User Reviews
    if (path === '/v1/reviews' && req.method === 'GET') {
      const r = await sbRest('zubro_reviews?select=id,name,isp,rating,body,created&status=eq.approved&order=created.desc&limit=40');
      const reviews = Array.isArray(r.data) ? r.data : [];
      const count = reviews.length;
      const average = count ? Number((reviews.reduce((a, x) => a + Number(x.rating || 5), 0) / count).toFixed(1)) : 0;
      return sendJson(res, 200, { reviews, count, average }, 'public, max-age=60');
    }

    if (path === '/v1/reviews' && req.method === 'POST') {
      const b = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
      if (b.website) return sendJson(res, 200, { ok: true });
      const rating = Number(b.rating);
      const name = clean(b.name, 40);
      const isp = clean(b.isp, 60);
      const body = clean(b.text, 600);
      const contact = clean(b.contact, 80);
      if (!(rating >= 1 && rating <= 5)) return sendJson(res, 400, { error: 'rating' });
      if (name.length < 2) return sendJson(res, 400, { error: 'name' });
      if (body.length < 5) return sendJson(res, 400, { error: 'text' });
      if (contact.length < 5) return sendJson(res, 400, { error: 'contact' });
      const ins = await sbRest('zubro_reviews', {
        method: 'POST',
        body: {
          name,
          isp,
          rating,
          body,
          contact,
          contact_key: sha256(contact.toLowerCase()),
          status: 'pending',
          created: Date.now(),
        },
      });
      if (!ins.ok && String(JSON.stringify(ins.data)).includes('duplicate')) {
        return sendJson(res, 409, { error: 'already' });
      }
      return sendJson(res, 200, { ok: true });
    }

    // 8. Stremio Online Addon Manifest & Empty/Ready Catalog
    if (path === '/stremio/manifest.json') {
      return sendJson(
        res,
        200,
        {
          id: 'com.zubrotv.bdix',
          version: '1.0.0',
          name: 'জুব্রো টিভি · ZUBRO TV BDIX',
          description: 'বাংলাদেশের BDIX FTP ও Live TV সার্ভারের নতুন মুভি, সিরিজ ও চ্যানেল — ZUBRO TV।',
          logo: `${SITE_URL}/icon.svg`,
          resources: ['catalog', 'meta', 'stream'],
          types: ['movie', 'series'],
          idPrefixes: ['janala:', 'tt'],
          catalogs: [
            { type: 'movie', id: 'janala-new', name: 'ZUBRO TV · নতুন মুভি' },
            { type: 'series', id: 'janala-new', name: 'ZUBRO TV · নতুন সিরিজ' },
          ],
        },
        'public, max-age=3600',
      );
    }
    if (path.startsWith('/stremio/')) {
      if (path.includes('/stream/')) return sendJson(res, 200, { streams: [] });
      if (path.includes('/meta/')) return sendJson(res, 200, { meta: null });
      return sendJson(res, 200, { metas: [] });
    }

    // 9. Owner Admin Panel APIs (/v1/admin/*)
    if (path === '/v1/admin/login' && req.method === 'POST') {
      const b = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
      const r = await sbRpc('zubro_admin_login', {
        p_username: String(b.username || 'admin').trim(),
        p_password: String(b.password || ''),
      });
      if (!r.ok || !r.data) return sendJson(res, 401, { error: 'Invalid credentials' });
      return sendJson(res, 200, { token: r.data });
    }

    if (path.startsWith('/v1/admin/')) {
      const tok = bearer(req);
      if (!tok) return sendJson(res, 401, { error: 'Unauthorized' });

      if (path === '/v1/admin/stats') {
        const [st, pls, srvs] = await Promise.all([
          sbRpc('zubro_admin_stats', { p_token: tok }),
          sbRpc('zubro_admin_list_playlists', { p_token: tok }),
          sbRpc('zubro_admin_list_ftp_servers', { p_token: tok }),
        ]);
        if (!st.ok) return sendJson(res, 401, { error: 'Unauthorized' });
        return sendJson(res, 200, {
          ...(st.data || { days: [], reviews: [] }),
          playlists: Array.isArray(pls.data) ? pls.data : [],
          servers: Array.isArray(srvs.data) ? srvs.data : [],
        });
      }

      if (path === '/v1/admin/reviews' && req.method === 'GET') {
        const status = urlObj.searchParams.get('status') || 'pending';
        const r = await sbRpc('zubro_admin_list_reviews', { p_token: tok, p_status: status });
        if (!r.ok) return sendJson(res, 401, { error: 'Unauthorized' });
        return sendJson(res, 200, Array.isArray(r.data) ? r.data : []);
      }

      const revMod = path.match(/^\/v1\/admin\/reviews\/(\d+)$/);
      if (revMod && req.method === 'POST') {
        const b = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
        const r = await sbRpc('zubro_admin_moderate_review', {
          p_token: tok,
          p_id: Number(revMod[1]),
          p_action: String(b.status || 'approved'),
        });
        if (!r.ok) return sendJson(res, 401, { error: 'Unauthorized' });
        return sendJson(res, 200, { ok: true });
      }

      if (path === '/v1/admin/playlists' && req.method === 'POST') {
        const b = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
        const r = await sbRpc('zubro_admin_upsert_playlist', {
          p_token: tok,
          p_id: b.id || null,
          p_name: String(b.name || ''),
          p_m3u_url: String(b.m3u_url || ''),
          p_description: String(b.description || ''),
          p_is_active: b.is_active !== false,
          p_sort_order: Number(b.sort_order || 0),
        });
        if (!r.ok) return sendJson(res, 400, { error: 'Failed' });
        return sendJson(res, 200, { playlist: r.data });
      }

      if (path === '/v1/admin/playlists' && req.method === 'DELETE') {
        const id = urlObj.searchParams.get('id');
        await sbRpc('zubro_admin_delete_playlist', { p_token: tok, p_id: id });
        return sendJson(res, 200, { ok: true });
      }

      if (path === '/v1/admin/servers' && req.method === 'POST') {
        const b = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
        const r = await sbRpc('zubro_admin_upsert_ftp_server', {
          p_token: tok,
          p_id: b.id || null,
          p_name: String(b.name || ''),
          p_server_url: String(b.server_url || ''),
          p_isp_name: String(b.isp_name || 'BDIX'),
          p_server_type: String(b.server_type || 'movie'),
          p_is_active: b.is_active !== false,
          p_sort_order: Number(b.sort_order || 0),
        });
        if (!r.ok) return sendJson(res, 400, { error: 'Failed' });
        return sendJson(res, 200, { server: r.data });
      }

      if (path === '/v1/admin/servers' && req.method === 'DELETE') {
        const id = urlObj.searchParams.get('id');
        await sbRpc('zubro_admin_delete_ftp_server', { p_token: tok, p_id: id });
        return sendJson(res, 200, { ok: true });
      }

      if (path === '/v1/admin/password' && req.method === 'POST') {
        const b = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
        const r = await sbRpc('zubro_admin_change_password', {
          p_token: tok,
          p_old_password: String(b.oldPassword || ''),
          p_new_password: String(b.newPassword || ''),
        });
        if (!r.ok || !r.data) return sendJson(res, 400, { error: 'Wrong current password' });
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'Not found', path });
  } catch (e) {
    return sendJson(res, 500, { error: e instanceof Error ? e.message : 'Server error' });
  }
}
