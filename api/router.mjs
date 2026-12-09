import { createHash } from 'node:crypto';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://eqmewqnhwrauhscbyslz.supabase.co';
const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVxbWV3cW5od3JhdWhzY2J5c2x6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMyNjc5NDgsImV4cCI6MjEwODg0Mzk0OH0.yLbFS7Mrkg0jsqyl0Yzb96IwfCmqQqxmTucjS5Ppcxw';
const GH_REPO = 'jubayer4455/zubro-tv';
const SITE_URL = 'https://zubrotv.vercel.app';
const DEFAULT_APK_URL = `https://github.com/${GH_REPO}/releases/download/beta/ZubroTV-Android.apk`;

const BUILTIN_CODES = {
  '77245': { code: '77245', label: 'Android TV / ফোন APK', file: 'ZubroTV-Android.apk', platform: 'android' },
  '777':   { code: '777',   label: 'Android TV / ফোন APK (আল্ট্রা-শর্ট)', file: 'ZubroTV-Android.apk', platform: 'android' },
  '88245': { code: '88245', label: 'Samsung Smart TV (.wgt)', file: 'ZubroTV-Samsung.wgt', platform: 'samsung' },
  '99245': { code: '99245', label: 'LG Smart TV (.ipk)', file: 'ZubroTV-LG.ipk', platform: 'lg' },
  '11245': { code: '11245', label: 'Windows PC Hub (.zip)', file: 'ZubroTV-Windows.zip', platform: 'windows' },
  '22245': { code: '22245', label: 'Mac Hub (.zip)', file: 'ZubroTV-Mac.zip', platform: 'mac' },
};

function releaseAssetUrl(file) {
  return `https://github.com/${GH_REPO}/releases/download/beta/${encodeURIComponent(file)}`;
}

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
    signal: AbortSignal.timeout(8000),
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
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, DELETE, OPTIONS');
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

function isSafePublicUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h === '0.0.0.0' || h === '::1' || h.includes(':')) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
      const [a, b] = h.split('.').map(Number);
      if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function parseAppConfig(row) {
  const raw = row || {};
  let primaryCode = '77245';
  let aftvCode = '';
  let customCodes = [];

  const dc = String(raw.downloader_code || '').trim();
  if (dc.startsWith('{')) {
    try {
      const parsed = JSON.parse(dc);
      if (parsed.primaryCode && /^\d{3,8}$/.test(String(parsed.primaryCode))) primaryCode = String(parsed.primaryCode);
      if (parsed.aftvCode && /^\d{4,8}$/.test(String(parsed.aftvCode))) aftvCode = String(parsed.aftvCode);
      if (Array.isArray(parsed.customCodes)) {
        customCodes = parsed.customCodes
          .filter((c) => c && /^\d{3,8}$/.test(String(c.code || '')) && /^https?:\/\//i.test(String(c.url || '')))
          .map((c) => ({ code: String(c.code), label: clean(c.label || 'Custom Download', 60), url: String(c.url).trim() }));
      }
    } catch {}
  } else if (/^\d{3,8}$/.test(dc)) {
    primaryCode = dc;
  }

  let apkUrl = String(raw.apk_download_url || '').trim();
  if (!apkUrl || /releases\/latest\/download\/zubro-tv\.apk/i.test(apkUrl)) {
    apkUrl = DEFAULT_APK_URL;
  }

  const announcement = String(raw.announcement || '').trim();
  const defaultOldNotice = /ZUBRO TV 2\.0 — Now with Live TV/i.test(announcement);

  return {
    latestVersion: String(raw.latest_version || '1.0.2'),
    apkUrl,
    primaryCode,
    aftvCode,
    customCodes,
    announcement: defaultOldNotice ? '' : announcement,
  };
}

async function loadConfig() {
  try {
    const r = await sbRest('zubro_app_config?select=*&id=eq.1');
    const row = Array.isArray(r.data) ? r.data[0] : null;
    return parseAppConfig(row);
  } catch {
    return parseAppConfig(null);
  }
}

function resolveShortCode(codeStr, cfg) {
  const c = String(codeStr || '').trim();
  if (!c) return null;

  for (const item of cfg.customCodes) {
    if (item.code === c) return { code: c, label: item.label, url: item.url, platform: 'custom' };
  }
  if (c === cfg.primaryCode || (cfg.aftvCode && c === cfg.aftvCode)) {
    return { code: c, label: 'ZUBRO TV — Android TV / ফোন APK', url: cfg.apkUrl || DEFAULT_APK_URL, platform: 'android' };
  }
  const b = BUILTIN_CODES[c];
  if (b) {
    const url = b.platform === 'android' ? cfg.apkUrl || DEFAULT_APK_URL : releaseAssetUrl(b.file);
    return { code: b.code, label: b.label, url, platform: b.platform };
  }
  return null;
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const urlObj = new URL(req.url, SITE_URL);
  const rawPath = urlObj.searchParams.get('__path') || urlObj.pathname;
  const path = rawPath.startsWith('/') ? rawPath : '/' + rawPath;

  try {
    // 1. Direct App Binary Downloads → GitHub Releases (beta / latest)
    const dlMatch = path.match(/^\/download\/([\w.-]+\.(apk|zip|exe|wgt|ipk))$/i);
    if (dlMatch) {
      const file = dlMatch[1];
      res.setHeader('Cache-Control', 'no-store');
      if (/^ZubroTV-Android\.apk$/i.test(file)) {
        const cfg = await loadConfig();
        return res.redirect(302, cfg.apkUrl || DEFAULT_APK_URL);
      }
      return res.redirect(302, releaseAssetUrl(file));
    }

    // 1b. Android TV Downloader Short-Code Redirects: /77245, /777, /d/77245, etc.
    const shortMatch = path.match(/^\/(?:d\/)?(\d{3,8})$/);
    if (shortMatch) {
      const code = shortMatch[1];
      const cfg = await loadConfig();
      const target = resolveShortCode(code, cfg);
      res.setHeader('Cache-Control', 'no-store');
      if (target) return res.redirect(302, target.url);
      return res.redirect(302, `/d?err=1&c=${encodeURIComponent(code)}`);
    }

    // 1c. Public Config & Short-Code Lookup APIs
    if (path === '/v1/config' && req.method === 'GET') {
      const cfg = await loadConfig();
      const codes = [
        { code: cfg.primaryCode, label: 'Android TV / ফোন APK', platform: 'android', url: `/d/${cfg.primaryCode}` },
        { code: '88245', label: 'Samsung Smart TV (.wgt)', platform: 'samsung', url: '/d/88245' },
        { code: '99245', label: 'LG Smart TV (.ipk)', platform: 'lg', url: '/d/99245' },
        { code: '11245', label: 'Windows PC Hub (.zip)', platform: 'windows', url: '/d/11245' },
        { code: '22245', label: 'Mac Hub (.zip)', platform: 'mac', url: '/d/22245' },
        ...cfg.customCodes.map((x) => ({ code: x.code, label: x.label, platform: 'custom', url: `/d/${x.code}` })),
      ];
      return sendJson(
        res,
        200,
        {
          primaryCode: cfg.primaryCode,
          aftvCode: cfg.aftvCode,
          apkUrl: cfg.apkUrl,
          announcement: cfg.announcement,
          latestVersion: cfg.latestVersion,
          codes,
        },
        'public, max-age=15, s-maxage=15, stale-while-revalidate=120',
      );
    }

    const codeLookupMatch = path.match(/^\/v1\/code\/(\d{3,8})$/);
    if (codeLookupMatch && req.method === 'GET') {
      const cfg = await loadConfig();
      const hit = resolveShortCode(codeLookupMatch[1], cfg);
      if (!hit) return sendJson(res, 404, { ok: false, error: 'কোডটি পাওয়া যায়নি' });
      return sendJson(res, 200, { ok: true, ...hit });
    }

    // 2. WhoAmI (Instant Vercel Edge Header ISP & ASN detection + fast fallback)
    if (path === '/v1/whoami') {
      const forwarded = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const country = req.headers['x-vercel-ip-country'] || 'BD';
      let city = '';
      try {
        city = decodeURIComponent(req.headers['x-vercel-ip-city'] || '');
      } catch {}
      let asn = Number(req.headers['x-vercel-ip-as-number'] || 0);
      let isp = '';
      try {
        isp = decodeURIComponent(req.headers['x-vercel-ip-org'] || '').trim();
      } catch {}

      if ((!isp || !asn) && forwarded && forwarded !== '127.0.0.1') {
        try {
          const r = await fetch(`https://ipwho.is/${encodeURIComponent(forwarded)}`, {
            signal: AbortSignal.timeout(1200),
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
      return sendJson(res, 200, { asn, isp: isp || 'Local Broadband ISP', country, city }, 'private, max-age=300');
    }

    // 2b. Public M3U Playlist & HLS Stream CORS/HTTP Proxy (for Web & WebView compatibility)
    if (path === '/v1/m3u-proxy' && req.method === 'GET') {
      const target = String(urlObj.searchParams.get('url') || '').trim();
      if (!isSafePublicUrl(target)) return sendJson(res, 400, { error: 'Invalid public URL' });
      const r = await fetch(target, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ZubroTV/1.0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) return sendJson(res, r.status, { error: 'Upstream failed' });
      const text = await r.text();
      setCors(res);
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8');
      return res.status(200).send(text.slice(0, 8 * 1024 * 1024));
    }

    if (path === '/v1/hls-proxy' && req.method === 'GET') {
      const target = String(urlObj.searchParams.get('url') || '').trim();
      const ua = String(urlObj.searchParams.get('ua') || '').trim();
      if (!isSafePublicUrl(target)) return sendJson(res, 400, { error: 'Invalid stream URL' });
      const r = await fetch(target, {
        headers: {
          'User-Agent': ua || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: '*/*',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(9000),
      });
      if (!r.ok) return res.status(r.status).end();
      const finalUrl = r.url || target;
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 7 * 1024 * 1024) return res.status(413).end();

      const headStr = buf.subarray(0, Math.min(buf.length, 256)).toString('utf8');
      const isManifest = headStr.includes('#EXTM3U') || ct.includes('mpegurl') || /\.m3u8(\?|$)/i.test(finalUrl);

      setCors(res);
      if (isManifest) {
        const rawText = buf.toString('utf8');
        const uaParam = ua ? `&ua=${encodeURIComponent(ua)}` : '';
        const rewritten = rawText
          .split(/\r?\n/)
          .map((line) => {
            const t = line.trim();
            if (!t) return line;
            if (t.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
                try {
                  const abs = new URL(uri, finalUrl).toString();
                  return `URI="/v1/hls-proxy?url=${encodeURIComponent(abs)}${uaParam}"`;
                } catch {
                  return _m;
                }
              });
            }
            try {
              const abs = new URL(t, finalUrl).toString();
              return `/v1/hls-proxy?url=${encodeURIComponent(abs)}${uaParam}`;
            } catch {
              return line;
            }
          })
          .join('\n');
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        return res.status(200).send(rewritten);
      }

      res.setHeader('Cache-Control', 'public, max-age=10');
      res.setHeader('Content-Type', ct || 'video/mp2t');
      return res.status(200).send(buf);
    }

    // 3. Directory Servers (Admin Default M3U + Admin Default FTP + Community Verified — Instant Sync!)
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
          admin: true,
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
            : /flixhub/i.test(u)
              ? 'flixhub'
              : /cineplex/i.test(u)
                ? 'cms'
                : /:8096\b|ctgstream|jellyfin/i.test(u)
                  ? 'jellyfin'
                  : /dhaka-flix|discoveryftp|ftp(?:[3489]|11|12)\.circleftp/i.test(u)
                    ? 'h5ai'
                    : 'autoindex';
        servers.push({
          id: 's_' + hashId(u),
          url: u,
          kind,
          name: f.name || 'BDIX Server',
          verified: true,
          admin: true,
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
          admin: false,
          reach: Array.isArray(c.reach) ? c.reach : [],
        });
      }

      const syncHash = sha256(servers.filter((s) => s.admin).map((s) => `${s.id}:${s.name}:${s.url}`).join('|'));
      return sendJson(res, 200, { servers, syncHash, updatedAt: Date.now() }, 'no-store, max-age=0');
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

    if ((path === '/v1/channels' || path === '/v1/catalog') && req.method === 'POST') {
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
    const normMeta = (s) =>
      String(s || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

    if (path === '/v1/trending') {
      try {
        const [mvRes, tvRes] = await Promise.allSettled([
          fetch('https://v3-cinemeta.strem.io/catalog/movie/top.json', { signal: AbortSignal.timeout(5000) }),
          fetch('https://v3-cinemeta.strem.io/catalog/series/top.json', { signal: AbortSignal.timeout(5000) }),
        ]);
        const mv = mvRes.status === 'fulfilled' && mvRes.value.ok ? (await mvRes.value.json()).metas || [] : [];
        const tv = tvRes.status === 'fulfilled' && tvRes.value.ok ? (await tvRes.value.json()).metas || [] : [];
        const mapItem = (m, type) => ({
          imdbId: m.id,
          title: m.name,
          year: Number(String(m.releaseInfo ?? m.year ?? '').slice(0, 4)) || undefined,
          poster: m.poster,
          backdrop: m.background,
          rating: Number(m.imdbRating) || undefined,
          type,
        });
        const items = [...mv.slice(0, 20).map((m) => mapItem(m, 'movie')), ...tv.slice(0, 12).map((m) => mapItem(m, 'series'))];
        return sendJson(res, 200, { items }, 'public, max-age=3600, s-maxage=3600');
      } catch {
        return sendJson(res, 200, { items: [] });
      }
    }

    if (path === '/v1/meta') {
      const q = (urlObj.searchParams.get('q') || '').trim();
      if (!q) return sendJson(res, 200, null);
      const t = urlObj.searchParams.get('t') === 'series' ? 'series' : 'movie';
      const y = Number(urlObj.searchParams.get('y')) || undefined;
      try {
        const sr = await fetch(`https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(q)}.json`, {
          signal: AbortSignal.timeout(5000),
        });
        const sj = sr.ok ? await sr.json() : { metas: [] };
        const nq = normMeta(q);
        let best = null;
        let bestScore = -1;
        for (const m of (sj.metas || []).slice(0, 12)) {
          const nm = normMeta(m.name);
          const my = Number(String(m.releaseInfo ?? m.year ?? '').slice(0, 4)) || undefined;
          let sc = nm === nq ? 10 : nm.startsWith(nq + ' ') || nq.startsWith(nm + ' ') ? 5 : 0;
          if (!sc) {
            const wa = new Set(nq.split(' ').filter(Boolean));
            const wb = new Set(nm.split(' ').filter(Boolean));
            let hit = 0;
            for (const w of wa) if (wb.has(w)) hit++;
            const ov = hit / Math.max(wa.size, wb.size, 1);
            if (ov >= 0.75) sc = 4;
          }
          if (!sc) continue;
          if (y && my) {
            if (my === y) sc += 3;
            else if (Math.abs(my - y) === 1) sc += 1;
            else if (Math.abs(my - y) > 2) continue;
          }
          if (sc > bestScore) {
            bestScore = sc;
            best = m;
          }
        }
        if (!best) return sendJson(res, 200, null, 'public, max-age=3600');
        let full = best;
        try {
          const fr = await fetch(`https://v3-cinemeta.strem.io/meta/${t}/${encodeURIComponent(best.id)}.json`, {
            signal: AbortSignal.timeout(4000),
          });
          if (fr.ok) {
            const fj = await fr.json();
            if (fj?.meta) full = fj.meta;
          }
        } catch {
          /* fall back to search summary */
        }
        const meta = {
          imdbId: full.id,
          title: full.name,
          year: Number(String(full.releaseInfo ?? full.year ?? '').slice(0, 4)) || y,
          poster: full.poster,
          backdrop: full.background,
          overview: full.description,
          rating: Number(full.imdbRating) || undefined,
          genres: full.genres ?? full.genre,
          cast: Array.isArray(full.cast) ? full.cast.slice(0, 6) : undefined,
          director: Array.isArray(full.director) ? full.director : full.director ? [full.director] : undefined,
          runtime: full.runtime,
          trailer: full.trailers?.[0]?.source || full.trailerStreams?.[0]?.ytId,
        };
        return sendJson(res, 200, meta, 'public, max-age=86400, s-maxage=86400');
      } catch {
        return sendJson(res, 200, null);
      }
    }

    // 7. Website User Reviews
    if (path === '/v1/reviews' && req.method === 'GET') {
      const r = await sbRest('zubro_reviews?select=id,name,isp,rating,body,created&status=eq.approved&order=created.desc&limit=40');
      const reviews = Array.isArray(r.data) ? r.data : [];
      const count = reviews.length;
      const average = count ? Number((reviews.reduce((a, x) => a + Number(x.rating || 5), 0) / count).toFixed(1)) : 0;
      return sendJson(res, 200, { reviews, count, average }, 'public, max-age=30, s-maxage=30, stale-while-revalidate=120');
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

    // 8. Stremio Online Addon Manifest & Ready Catalog
    if (path === '/stremio/manifest.json') {
      return sendJson(
        res,
        200,
        {
          id: 'com.zubrotv.bdix',
          version: '1.0.2',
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
        const [st, pls, srvs, cfg] = await Promise.all([
          sbRpc('zubro_admin_stats', { p_token: tok }),
          sbRpc('zubro_admin_list_playlists', { p_token: tok }),
          sbRpc('zubro_admin_list_ftp_servers', { p_token: tok }),
          loadConfig(),
        ]);
        if (!st.ok) return sendJson(res, 401, { error: 'Unauthorized' });
        return sendJson(res, 200, {
          ...(st.data || { days: [], reviews: [] }),
          playlists: Array.isArray(pls.data) ? pls.data : [],
          servers: Array.isArray(srvs.data) ? srvs.data : [],
          config: cfg,
        });
      }

      if (path === '/v1/admin/config' && req.method === 'POST') {
        const b = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
        const primaryCode = /^\d{3,8}$/.test(String(b.primaryCode || '').trim()) ? String(b.primaryCode).trim() : '77245';
        const aftvCode = /^\d{4,8}$/.test(String(b.aftvCode || '').trim()) ? String(b.aftvCode).trim() : '';
        const customCodes = Array.isArray(b.customCodes)
          ? b.customCodes
              .filter((c) => c && /^\d{3,8}$/.test(String(c.code || '')) && /^https?:\/\//i.test(String(c.url || '')))
              .map((c) => ({ code: String(c.code).trim(), label: clean(c.label || 'Custom', 60), url: String(c.url).trim() }))
          : [];
        const encodedCodes = JSON.stringify({ primaryCode, aftvCode, customCodes });
        const apkUrl = String(b.apkUrl || '').trim() || DEFAULT_APK_URL;
        const announcement = clean(b.announcement || '', 240);
        const latestVersion = clean(b.latestVersion || '1.0.2', 20);

        const r = await sbRpc('zubro_admin_update_config', {
          p_token: tok,
          p_latest_version: latestVersion,
          p_apk_download_url: apkUrl,
          p_downloader_code: encodedCodes,
          p_announcement: announcement,
        });
        if (!r.ok) return sendJson(res, 400, { error: 'Failed to update config' });
        return sendJson(res, 200, { ok: true, config: await loadConfig() });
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

      if (path === '/v1/admin/test-m3u' && req.method === 'POST') {
        const b = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
        const m3uUrl = String(b.url || '').trim();
        if (!isSafePublicUrl(m3uUrl)) return sendJson(res, 400, { ok: false, error: 'শুধু পাবলিক http/https M3U লিংক টেস্ট করা যাবে' });
        try {
          const r = await fetch(m3uUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 ZubroTV-Checker/1.0' },
            signal: AbortSignal.timeout(9000),
          });
          if (!r.ok) return sendJson(res, 200, { ok: false, error: `সার্ভার রেসপন্স: HTTP ${r.status}` });
          const txt = await r.text();
          const lines = txt.split(/\r?\n/);
          const streamUrls = lines.map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && /^https?:\/\//i.test(l));
          if (!streamUrls.length) return sendJson(res, 200, { ok: false, error: 'এই লিংকে কোনো চ্যানেল পাওয়া যায়নি' });
          const samples = streamUrls.slice(0, 6);
          let alive = 0;
          await Promise.all(
            samples.map(async (su) => {
              try {
                const sr = await fetch(su, { method: 'GET', signal: AbortSignal.timeout(3500) });
                if (sr.ok) alive++;
                await sr.body?.cancel?.().catch(() => {});
              } catch {}
            }),
          );
          return sendJson(res, 200, { ok: true, total: streamUrls.length, sampleChecked: samples.length, sampleAlive: alive });
        } catch (err) {
          return sendJson(res, 200, { ok: false, error: 'লিংকটি খোলা যাচ্ছে না (Timeout / Offline)' });
        }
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
