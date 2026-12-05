/**
 * Janala community directory — a tiny, free Cloudflare Worker + D1 database.
 *
 * It only stores PUBLIC server addresses (never sessions/passwords) plus anonymous
 * "works on ISP X" statistics. The cloud can't reach BDIX servers itself, so every
 * app reports what it can reach, and a server becomes "verified" once two different
 * people have confirmed it. This is how a server added in Khulna shows up automatically
 * for a user in Dhaka whose ISP also peers with it.
 */
import { isAllowedServerUrl, isPrivateIPv4, netPolicy, normalizeUrl, serverIdFor, stripSecrets } from '../../packages/core/src/net';
import { manifest, parseExtra, parseId, stremioId, toMeta, toStreams } from '../../packages/core/src/stremio';
import type { Title } from '../../packages/core/src/catalog';
import { titleKey } from '../../packages/core/src/parse';
import type { StreamSource } from '../../packages/core/src/stremio';

interface Env {
  DB: D1Database;
  TMDB_KEY?: string;
  ADMIN_TOKEN?: string;
  SALT?: string;
  /** local testing only: accept 127.0.0.1 links */
  DEV_LOOPBACK?: string;
}

const KINDS = new Set(['h5ai', 'autoindex', 'emby', 'jellyfin', 'livetv', 'm3u', 'cms', 'flixhub', 'softin', 'portal']);
const MAX_BODY = 32 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};
const SEC = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...SEC, ...extra } });
}
const err = (status: number, message: string) => json({ error: message }, status);

async function sha(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

function clientIp(req: Request) {
  return req.headers.get('CF-Connecting-IP') ?? '0.0.0.0';
}

function cf(req: Request) {
  const c = (req as unknown as { cf?: { asn?: number; asOrganization?: string; country?: string; city?: string } }).cf ?? {};
  return { asn: Number(c.asn ?? 0), isp: String(c.asOrganization ?? 'Unknown ISP').slice(0, 80), country: c.country, city: c.city };
}

/** Fixed-window rate limit stored in D1. */
/** Per-isolate limiter for high-volume read endpoints: costs no D1 writes (D1 free tier = 100k rows written/day). */
const memRate = new Map<string, { count: number; reset: number }>();
function limitedMem(key: string, max: number, windowSec: number): boolean {
  const now = Date.now();
  if (memRate.size > 5000) for (const [k, v] of memRate) if (v.reset < now) memRate.delete(k);
  const r = memRate.get(key);
  if (!r || r.reset < now) {
    memRate.set(key, { count: 1, reset: now + windowSec * 1000 });
    return false;
  }
  return ++r.count > max;
}

async function limited(env: Env, key: string, max: number, windowSec: number): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT count, reset FROM rate WHERE key = ?').bind(key).first<{ count: number; reset: number }>();
  if (!row || row.reset < now) {
    await env.DB.prepare('INSERT OR REPLACE INTO rate (key, count, reset) VALUES (?, 1, ?)').bind(key, now + windowSec).run();
    return false;
  }
  if (row.count >= max) return true;
  await env.DB.prepare('UPDATE rate SET count = count + 1 WHERE key = ?').bind(key).run();
  return false;
}

async function readJson<T>(req: Request): Promise<T> {
  const len = Number(req.headers.get('Content-Length') ?? 0);
  if (len > MAX_BODY) throw new Error('Body too large');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new Error('Body too large');
  return JSON.parse(text) as T;
}

function cleanText(s: unknown, max: number): string {
  return String(s ?? '')
    .replace(/[<>"'`\\\u0000-\u001f]/g, '')
    .trim()
    .slice(0, max);
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Tables are created automatically on first use: no manual database setup needed.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS reviews ( id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, isp TEXT, rating INTEGER NOT NULL, body TEXT NOT NULL, contact TEXT NOT NULL, contact_key TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL )`,
  `CREATE TABLE IF NOT EXISTS active ( day TEXT NOT NULL, dev TEXT NOT NULL, PRIMARY KEY (day, dev) )`,
  `CREATE TABLE IF NOT EXISTS servers ( id          TEXT PRIMARY KEY, url         TEXT NOT NULL UNIQUE, kind        TEXT NOT NULL, name        TEXT NOT NULL, roots       TEXT, status      TEXT NOT NULL DEFAULT 'pending', created_at  INTEGER NOT NULL, verified_at INTEGER, submitter   TEXT, reports     INTEGER NOT NULL DEFAULT 0 )`,
  `CREATE INDEX IF NOT EXISTS servers_status ON servers(status)`,
  `CREATE TABLE IF NOT EXISTS reach ( server_id TEXT NOT NULL, asn       INTEGER NOT NULL, isp       TEXT, ok        INTEGER NOT NULL DEFAULT 0, fail      INTEGER NOT NULL DEFAULT 0, last_ok   INTEGER, PRIMARY KEY (server_id, asn) )`,
  `CREATE TABLE IF NOT EXISTS witness ( server_id TEXT NOT NULL, ip_hash   TEXT NOT NULL, PRIMARY KEY (server_id, ip_hash) )`,
  `CREATE TABLE IF NOT EXISTS rate ( key   TEXT PRIMARY KEY, count INTEGER NOT NULL, reset INTEGER NOT NULL )`,
  `CREATE TABLE IF NOT EXISTS pairs ( code    TEXT PRIMARY KEY, url     TEXT, created INTEGER NOT NULL )`,
  `CREATE TABLE IF NOT EXISTS addon_titles ( key TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, year INTEGER, poster TEXT, meta TEXT, cats TEXT NOT NULL DEFAULT '', quality TEXT, added INTEGER NOT NULL, hits INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS addon_titles_new ON addon_titles(type, added DESC)`,
  `CREATE INDEX IF NOT EXISTS addon_titles_hot ON addon_titles(type, hits DESC)`,
  `CREATE TABLE IF NOT EXISTS addon_streams ( key TEXT NOT NULL, server_id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (key, server_id) )`,
  `CREATE INDEX IF NOT EXISTS addon_streams_server ON addon_streams(server_id)`,
  `CREATE TABLE IF NOT EXISTS addon_channels ( server_id TEXT NOT NULL, slug TEXT NOT NULL, name TEXT NOT NULL, logo TEXT, grp TEXT, url TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (server_id, slug) )`,
  `CREATE INDEX IF NOT EXISTS addon_channels_slug ON addon_channels(slug)`,
];
// The tables already exist in production; this only matters on a fresh database. If it fails (e.g. the
// D1 free tier's daily write limit is used up, which also refuses this batch) reads must keep working,
// so a failure never blocks the request — it's retried a minute later.
let schemaReady: Promise<unknown> | null = null;
let schemaFailedAt = 0;
function ensureSchema(env: Env) {
  if (!schemaReady && Date.now() - schemaFailedAt > 60_000)
    schemaReady = env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q))).catch(() => {
      schemaReady = null;
      schemaFailedAt = Date.now();
    });
  return schemaReady ?? Promise.resolve();
}

// ── handlers ─────────────────────────────────────────────────────────────────

async function listServers(env: Env) {
  const rows = await env.DB.prepare(
    `SELECT s.id, s.url, s.kind, s.name, s.roots, s.status, s.created_at,
            (SELECT json_group_array(json_object('asn', r.asn, 'isp', r.isp, 'ok', r.ok, 'fail', r.fail, 'lastOk', r.last_ok))
               FROM reach r WHERE r.server_id = s.id) AS reach
       FROM servers s WHERE s.status != 'blocked' AND s.reports < 10
       ORDER BY s.status = 'verified' DESC, s.created_at DESC LIMIT 2000`,
  ).all<{ id: string; url: string; kind: string; name: string; roots: string | null; status: string; created_at: number; reach: string }>();
  const servers = rows.results.map((r) => ({
    id: r.id,
    url: r.url,
    kind: r.kind,
    name: r.name,
    roots: r.roots ? JSON.parse(r.roots) : undefined,
    verified: r.status === 'verified',
    addedAt: r.created_at,
    reach: JSON.parse(r.reach || '[]'),
  }));
  return json({ servers, updatedAt: Date.now() }, 200, { 'Cache-Control': 'public, max-age=300' });
}

async function addServer(req: Request, env: Env) {
  const ip = clientIp(req);
  if (await limited(env, 'add:' + ip, 30, 86400)) return err(429, 'Too many submissions today');
  const body = await readJson<{ url?: string; kind?: string; name?: string; roots?: string[] }>(req);
  if (!body.url || !body.kind || !KINDS.has(body.kind)) return err(400, 'url and a valid kind are required');
  let url: string;
  try {
    url = stripSecrets(normalizeUrl(body.url));
  } catch {
    return err(400, 'Invalid URL');
  }
  if (!isAllowedServerUrl(url)) return err(400, 'This address is not allowed');
  const roots = Array.isArray(body.roots)
    ? body.roots.filter((r) => typeof r === 'string' && r.startsWith('/') && r.length < 300 && !r.includes('..')).slice(0, 50)
    : [];
  const id = serverIdFor(url);
  const name = cleanText(body.name, 60) || new URL(url).host;
  const submitter = await sha((env.SALT ?? '') + ip);
  const existing = await env.DB.prepare('SELECT id, roots FROM servers WHERE id = ?').bind(id).first<{ id: string; roots: string | null }>();
  if (existing) {
    // merge newly discovered sub-folders
    const merged = [...new Set([...(existing.roots ? (JSON.parse(existing.roots) as string[]) : []), ...roots])].slice(0, 80);
    await env.DB.prepare('UPDATE servers SET roots = ? WHERE id = ?').bind(merged.length ? JSON.stringify(merged) : null, id).run();
    return json({ id, status: 'exists' });
  }
  await env.DB.prepare('INSERT INTO servers (id, url, kind, name, roots, status, created_at, submitter) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, url, body.kind, name, roots.length ? JSON.stringify(roots) : null, 'pending', Date.now(), submitter)
    .run();
  // the submitter could reach it → first witness
  await env.DB.prepare('INSERT OR IGNORE INTO witness (server_id, ip_hash) VALUES (?, ?)').bind(id, submitter).run();
  return json({ id, status: 'pending' }, 201);
}

async function reportReach(req: Request, env: Env) {
  const ip = clientIp(req);
  if (await limited(env, 'reach:' + ip, 60, 3600)) return err(429, 'Slow down');
  const { asn, isp } = cf(req);
  const body = await readJson<{ results?: { id: string; ok: boolean; kind?: string }[] }>(req);
  const results = (body.results ?? []).filter((r) => typeof r.id === 'string' && r.id.length < 20).slice(0, 300);
  if (!results.length) return json({ ok: true });
  const ipHash = await sha((env.SALT ?? '') + ip);
  const now = Date.now();
  const stmts: D1PreparedStatement[] = [];
  for (const r of results) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO reach (server_id, asn, isp, ok, fail, last_ok) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM servers WHERE id = ?)
         ON CONFLICT(server_id, asn) DO UPDATE SET ok = ok + excluded.ok, fail = fail + excluded.fail, last_ok = COALESCE(excluded.last_ok, last_ok), isp = excluded.isp`,
      ).bind(r.id, asn, isp, r.ok ? 1 : 0, r.ok ? 0 : 1, r.ok ? now : null, r.id),
    );
    if (r.ok)
      stmts.push(
        env.DB.prepare('INSERT OR IGNORE INTO witness (server_id, ip_hash) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM servers WHERE id = ? AND (? IS NULL OR kind = ?))').bind(
          r.id,
          ipHash,
          r.id,
          r.kind ?? null,
          r.kind ?? null,
        ),
      );
  }
  stmts.push(
    env.DB.prepare(
      `UPDATE servers SET status = 'verified', verified_at = ? WHERE status = 'pending' AND (SELECT COUNT(*) FROM witness w WHERE w.server_id = servers.id) >= 2`,
    ).bind(now),
  );
  await env.DB.batch(stmts);
  return json({ ok: true });
}

async function report(req: Request, env: Env) {
  const ip = clientIp(req);
  if (await limited(env, 'report:' + ip, 20, 86400)) return err(429, 'Too many reports');
  const body = await readJson<{ id?: string; reason?: string }>(req);
  if (!body.id) return err(400, 'id required');
  await env.DB.prepare('UPDATE servers SET reports = reports + 1 WHERE id = ?').bind(String(body.id).slice(0, 20)).run();
  return json({ ok: true });
}

// ── TMDB proxy (keeps the key secret, caches at the edge) ────────────────────
async function tmdb(env: Env, path: string, params: Record<string, string>) {
  if (!env.TMDB_KEY) throw new Error('TMDB not configured');
  const u = new URL('https://api.themoviedb.org/3/' + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const bearer = env.TMDB_KEY.length > 40;
  if (!bearer) u.searchParams.set('api_key', env.TMDB_KEY);
  const res = await fetch(u.toString(), {
    headers: bearer ? { Authorization: `Bearer ${env.TMDB_KEY}`, Accept: 'application/json' } : { Accept: 'application/json' },
    cf: { cacheTtl: 86400 * 7, cacheEverything: true },
  } as RequestInit);
  if (!res.ok) throw new Error('TMDB ' + res.status);
  return res.json() as Promise<any>;
}

const IMG = 'https://image.tmdb.org/t/p/';
const GENRES: Record<number, string> = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy',
  36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Science Fiction', 53: 'Thriller', 10752: 'War', 37: 'Western',
  10759: 'Action', 10765: 'Sci-Fi & Fantasy', 10762: 'Family', 10768: 'War',
};

function shapeMeta(r: any, type: string) {
  return {
    tmdbId: r.id,
    title: r.title ?? r.name,
    year: Number((r.release_date ?? r.first_air_date ?? '').slice(0, 4)) || undefined,
    poster: r.poster_path ? IMG + 'w342' + r.poster_path : undefined,
    backdrop: r.backdrop_path ? IMG + 'w1280' + r.backdrop_path : undefined,
    overview: r.overview ? String(r.overview).slice(0, 600) : undefined,
    rating: r.vote_average ? Math.round(r.vote_average * 10) / 10 : undefined,
    genres: (r.genre_ids ?? []).map((g: number) => GENRES[g]).filter(Boolean),
    type,
  };
}

async function meta(req: Request, env: Env) {
  const u = new URL(req.url);
  const q = cleanText(u.searchParams.get('q'), 120);
  const y = u.searchParams.get('y') ?? '';
  const t = u.searchParams.get('t') === 'series' ? 'tv' : 'movie';
  if (!q) return err(400, 'q required');
  if (limitedMem('meta:' + clientIp(req), 3000, 3600)) return err(429, 'Slow down');
  const params: Record<string, string> = { query: q, include_adult: 'false' };
  if (/^\d{4}$/.test(y)) params[t === 'tv' ? 'first_air_date_year' : 'year'] = y;
  const cache = (caches as unknown as { default: Cache }).default;
  const ck = new Request(`https://meta.cache/${t}/${encodeURIComponent(q.toLowerCase())}/${y}`);
  const hit = await cache.match(ck);
  if (hit) return new Response(hit.body, hit);
  let res: Response;
  try {
    let data = await tmdb(env, `search/${t}`, params);
    if (!data.results?.length && params.year) {
      delete params.year;
      data = await tmdb(env, `search/${t}`, params);
    }
    const r = data.results?.[0];
    res = json(r ? shapeMeta(r, t) : null, 200, { 'Cache-Control': 'public, max-age=604800' });
  } catch {
    res = json(null, 200, { 'Cache-Control': 'public, max-age=3600' });
  }
  await cache.put(ck, res.clone());
  return res;
}

async function trending(env: Env) {
  const [m, tv] = await Promise.all([tmdb(env, 'trending/movie/week', {}), tmdb(env, 'trending/tv/week', {})]);
  const items = [...(m.results ?? []).map((r: any) => shapeMeta(r, 'movie')), ...(tv.results ?? []).map((r: any) => shapeMeta(r, 'tv'))];
  return json({ items }, 200, { 'Cache-Control': 'public, max-age=21600' });
}

// ── TV ⇄ phone pairing ──────────────────────────────────────────────────────
async function newPair(req: Request, env: Env) {
  if (await limited(env, 'pair:' + clientIp(req), 30, 3600)) return err(429, 'Slow down');
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
  await env.DB.prepare('INSERT OR REPLACE INTO pairs (code, url, created) VALUES (?, NULL, ?)').bind(code, Date.now()).run();
  return json({ code, expiresIn: 600 });
}

async function getPair(env: Env, code: string) {
  const row = await env.DB.prepare('SELECT url, created FROM pairs WHERE code = ?').bind(code).first<{ url: string | null; created: number }>();
  if (!row || Date.now() - row.created > 600_000) return err(404, 'Code expired');
  if (row.url) await env.DB.prepare('DELETE FROM pairs WHERE code = ?').bind(code).run();
  return json({ url: row.url });
}

async function setPair(req: Request, env: Env, code: string) {
  if (await limited(env, 'pairset:' + clientIp(req), 20, 3600)) return pairPage(code, 'Too many tries, wait a bit.');
  const form = await req.formData();
  let url = String(form.get('url') ?? '');
  try {
    url = normalizeUrl(url); // the session (if any) is kept: it goes only to this user's TV, and is deleted after delivery
  } catch {
    return pairPage(code, 'That does not look like a link.');
  }
  if (!isAllowedServerUrl(url)) return pairPage(code, 'This address is not allowed.');
  const res = await env.DB.prepare('UPDATE pairs SET url = ? WHERE code = ? AND created > ?').bind(url, code, Date.now() - 600_000).run();
  return pairPage(code, res.meta.changes ? 'ok' : 'This code has expired. Look at your TV for a new one.');
}

function pairPage(code: string, msg = '') {
  const ok = msg === 'ok';
  const html = `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Janala — Add server to TV</title><style>
body{margin:0;font-family:system-ui,'Hind Siliguri',sans-serif;background:#0b0b10;color:#f5f5f7;display:grid;place-items:center;min-height:100vh}
main{width:min(92vw,420px);background:#16161d;border:1px solid #2a2a35;border-radius:20px;padding:28px}
h1{font-size:22px;margin:0 0 6px}p{color:#a1a1aa;margin:0 0 18px;line-height:1.6}
input{width:100%;box-sizing:border-box;font-size:18px;padding:14px;border-radius:12px;border:1px solid #333;background:#0b0b10;color:#fff}
button{margin-top:14px;width:100%;font-size:18px;padding:14px;border:0;border-radius:12px;background:#e50914;color:#fff;font-weight:600}
.code{font-size:28px;letter-spacing:6px;font-weight:700;color:#fff}.msg{margin-top:14px;color:#fca5a5}.ok{color:#86efac;font-size:20px}
</style></head><body><main>
${ok ? `<h1 class="ok">✓ পাঠানো হয়েছে!</h1><p>আপনার টিভিতে কয়েক সেকেন্ডের মধ্যে সার্ভারটি যুক্ত হবে। এই পেজ বন্ধ করে দিন।<br>Sent! Your TV will add it in a few seconds.</p>` : `
<h1>টিভিতে সার্ভার যোগ করুন</h1><p>Add a server to your TV. Code: <span class="code">${code}</span></p>
<form method="post"><input name="url" inputmode="url" autocomplete="off" placeholder="http://172.16.50.4" required autofocus>
<button type="submit">টিভিতে পাঠান · Send to TV</button></form>${msg ? `<div class="msg">${msg}</div>` : ''}`}
</main></body></html>`;
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', ...SEC, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'" },
  });
}

// ── admin (moderation) ───────────────────────────────────────────────────────
// ── Website reviews (moderated) ─────────────────────────────────────────────────
// Anyone can send one review with an email, a BD mobile number or a Facebook link. The contact is
// never published: it only lets the owner check the person is real, and keeps it to one review each.
function parseContact(raw: unknown): { show: string; key: string } | null {
  const c = String(raw ?? '').trim().slice(0, 200);
  if (/^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i.test(c)) return { show: c, key: 'e:' + c.toLowerCase() };
  const digits = c.replace(/[\s-]/g, '');
  const m = digits.match(/^(?:\+?88)?(01[3-9]\d{8})$/);
  if (m) return { show: m[1], key: 'p:' + m[1] };
  try {
    const u = new URL(/^https?:\/\//i.test(c) ? c : 'https://' + c);
    const host = u.hostname.toLowerCase().replace(/^(www|m|web|mbasic)\./, '');
    if (['facebook.com', 'fb.com'].includes(host) && u.pathname.length > 1) {
      const id = u.pathname === '/profile.php' ? 'id=' + (u.searchParams.get('id') ?? '') : u.pathname.replace(/\/+$/, '').toLowerCase();
      if (id.length > 3) return { show: `https://facebook.com${u.pathname}${u.pathname === '/profile.php' ? u.search : ''}`, key: 'f:' + id };
    }
  } catch {
    /* not a link */
  }
  return null;
}

async function addReview(req: Request, env: Env) {
  const b = await readJson<{ name?: string; isp?: string; rating?: number; text?: string; contact?: string; website?: string }>(req);
  if (b.website) return json({ ok: true }); // honeypot: bots fill every field
  const name = cleanText(b.name, 40);
  const text = cleanText(b.text, 600);
  const rating = Math.round(Number(b.rating));
  const contact = parseContact(b.contact);
  if (name.length < 2) return err(400, 'name');
  if (!(rating >= 1 && rating <= 5)) return err(400, 'rating');
  if (text.length < 5) return err(400, 'text');
  if (!contact) return err(400, 'contact');
  const ipKey = await sha((env.SALT ?? '') + clientIp(req));
  if (await limited(env, 'rev:' + ipKey, 5, 86400)) return err(429, 'Too many reviews today');
  const key = await sha((env.SALT ?? '') + contact.key);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO reviews (name, isp, rating, body, contact, contact_key, status, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(name, cleanText(b.isp, 60) || null, rating, text, contact.show, key, 'pending', Date.now())
    .run();
  if (!r.meta.changes) return err(409, 'already');
  return json({ ok: true });
}

async function listReviews(env: Env) {
  const rows = await env.DB.prepare(`SELECT id, name, isp, rating, body, created FROM reviews WHERE status = 'approved' ORDER BY created DESC LIMIT 60`).all();
  const agg = await env.DB.prepare(`SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE status = 'approved'`).first<{ n: number; avg: number | null }>();
  return json({ reviews: rows.results, count: agg?.n ?? 0, average: agg?.avg ? Math.round(agg.avg * 10) / 10 : null }, 200, { 'Cache-Control': 'public, max-age=120' });
}

/** Daily active devices: the app sends a random id once a day; nothing else about the device. */
async function hello(req: Request, env: Env) {
  const b = await readJson<{ dev?: string }>(req);
  const dev = String(b.dev ?? '');
  if (!/^[a-f0-9]{16,40}$/.test(dev)) return err(400, 'dev');
  if (limitedMem('hello:' + clientIp(req), 200, 3600)) return err(429, 'Slow down');
  const day = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10); // Bangladesh day
  await env.DB.prepare('INSERT OR IGNORE INTO active (day, dev) VALUES (?, ?)').bind(day, dev).run();
  return json({ ok: true });
}

async function admin(req: Request, env: Env, path: string) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 24 || !timingSafeEqual(token, env.ADMIN_TOKEN)) return err(401, 'Unauthorized');
  if (req.method === 'GET' && path === '/v1/admin/servers') {
    const status = new URL(req.url).searchParams.get('status') ?? 'pending';
    const rows = await env.DB.prepare('SELECT * FROM servers WHERE status = ? ORDER BY reports DESC, created_at DESC LIMIT 500').bind(status).all();
    return json(rows.results);
  }
  const m = path.match(/^\/v1\/admin\/servers\/([a-z0-9]{1,20})$/);
  if (req.method === 'POST' && m) {
    const body = await readJson<{ status?: string; name?: string }>(req);
    if (body.status && !['pending', 'verified', 'blocked'].includes(body.status)) return err(400, 'bad status');
    if (body.status) await env.DB.prepare('UPDATE servers SET status = ?, reports = 0 WHERE id = ?').bind(body.status, m[1]).run();
    if (body.name) await env.DB.prepare('UPDATE servers SET name = ? WHERE id = ?').bind(cleanText(body.name, 60), m[1]).run();
    return json({ ok: true });
  }
  if (req.method === 'GET' && path === '/v1/admin/reviews') {
    const status = new URL(req.url).searchParams.get('status') ?? 'pending';
    const rows = await env.DB.prepare('SELECT id, name, isp, rating, body, contact, status, created FROM reviews WHERE status = ? ORDER BY created DESC LIMIT 300').bind(status).all();
    return json(rows.results);
  }
  const rv = path.match(/^\/v1\/admin\/reviews\/(\d{1,10})$/);
  if (req.method === 'POST' && rv) {
    const body = await readJson<{ status?: string }>(req);
    if (body.status === 'delete') await env.DB.prepare('DELETE FROM reviews WHERE id = ?').bind(Number(rv[1])).run();
    else if (['pending', 'approved', 'rejected'].includes(String(body.status))) await env.DB.prepare('UPDATE reviews SET status = ? WHERE id = ?').bind(body.status, Number(rv[1])).run();
    else return err(400, 'bad status');
    return json({ ok: true });
  }
  if (req.method === 'GET' && path === '/v1/admin/stats') {
    const days = await env.DB.prepare('SELECT day, COUNT(*) AS devices FROM active GROUP BY day ORDER BY day DESC LIMIT 60').all();
    const rev = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM reviews GROUP BY status').all();
    return json({ days: days.results, reviews: rev.results });
  }
  return err(404, 'Not found');
}

// ── Nationwide Stremio addon ───────────────────────────────────────────────────────────────
// A server's catalog is the same for everyone; only who can reach it differs. Janala PC apps
// anywhere upload what each server has (newest titles + playable links). A Stremio user on any
// ISP gets every server's titles, minus servers known not to work from their ISP (reach table).
interface UpTitle {
  key: string;
  title: string;
  year?: number;
  type: 'movie' | 'series';
  poster?: string;
  addedAt?: number;
  categories?: string[];
  tags?: string[];
  quality?: string;
  hits?: number;
  meta?: Record<string, unknown>;
  streams: StreamSource;
}

const cleanMeta = (m: Record<string, unknown> | undefined) => {
  if (!m) return undefined;
  const str = (v: unknown, n: number) => (typeof v === 'string' && v ? cleanText(v, n) : undefined);
  const https = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v.slice(0, 500) : undefined);
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => cleanText(x, 60)) : undefined);
  return {
    title: str(m.title, 200),
    poster: https(m.poster),
    backdrop: https(m.backdrop),
    overview: str(m.overview, 600),
    rating: Number(m.rating) || undefined,
    genres: list(m.genres, 5),
    imdbId: typeof m.imdbId === 'string' && /^tt\d+$/.test(m.imdbId) ? m.imdbId : undefined,
    cast: list(m.cast, 5),
    director: list(m.director, 2),
    runtime: str(m.runtime, 20),
  };
};

/** POST /v1/channels  { server: {id,url,name,kind}, channels: {name,logo,category,url}[] }  — live TV for the addon */
const chanSlug = (n: string) =>
  n
    .toLowerCase()
    .replace(/\b(hd|sd|fhd|uhd|4k|live|tv)\b/g, (w) => (w === 'tv' ? 'tv' : ''))
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, '');
async function putChannels(req: Request, env: Env) {
  const ip = clientIp(req);
  if (await limited(env, 'ch:' + (await sha((env.SALT ?? '') + ip)), 60, 3600)) return err(429, 'Too many uploads');
  const text = await req.text();
  if (text.length > 2_000_000) return err(413, 'Too large');
  const body = JSON.parse(text) as { server?: { url?: string; name?: string; kind?: string }; channels?: { name?: unknown; logo?: unknown; category?: unknown; url?: unknown }[] };
  const sv = body.server ?? {};
  const url = typeof sv.url === 'string' ? normalizeUrl(stripSecrets(sv.url)) : '';
  if (!url || !isAllowedServerUrl(url) || (sv.kind !== 'm3u' && sv.kind !== 'livetv')) return err(400, 'Bad server');
  const id = await serverIdFor(url);
  const name = cleanText(sv.name, 80) || new URL(url).hostname;
  await env.DB.prepare('INSERT OR IGNORE INTO servers (id, url, kind, name, status, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, url, sv.kind, name, 'pending', Date.now()).run();
  const now = Date.now();
  const seen = new Set<string>();
  const rows: D1PreparedStatement[] = [];
  for (const c of (Array.isArray(body.channels) ? body.channels : []).slice(0, 800)) {
    const cu = typeof c?.url === 'string' ? c.url : '';
    let ok = false;
    try {
      const u = new URL(cu);
      // panel links with session tokens expire within minutes, so only lasting links are shared
      ok = (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && cu.length < 600 && !(sv.kind === 'livetv' && /token|sess|auth|key|exp|sig/i.test(u.search));
    } catch {
      ok = false;
    }
    const cn = cleanText(c?.name, 80);
    const slug = chanSlug(cn);
    if (!ok || !cn || !slug || seen.has(slug)) continue;
    seen.add(slug);
    const logo = typeof c.logo === 'string' && /^https?:\/\//.test(c.logo) && c.logo.length < 400 ? c.logo : null;
    rows.push(
      env.DB.prepare(
        `INSERT INTO addon_channels (server_id, slug, name, logo, grp, url, updated) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(server_id, slug) DO UPDATE SET name = excluded.name, logo = excluded.logo, grp = excluded.grp, url = excluded.url, updated = excluded.updated
         WHERE addon_channels.url IS NOT excluded.url OR addon_channels.name IS NOT excluded.name OR addon_channels.logo IS NOT excluded.logo
           OR addon_channels.grp IS NOT excluded.grp OR addon_channels.updated < excluded.updated - 86400000`,
      ).bind(id, slug, cn, logo, cleanText(c.category, 40) || null, cu, now),
    );
  }
  rows.push(env.DB.prepare('DELETE FROM addon_channels WHERE server_id = ? AND updated < ?').bind(id, now - 3 * 86400000));
  for (let i = 0; i < rows.length; i += 90) await env.DB.batch(rows.slice(i, i + 90));
  return json({ ok: true, channels: seen.size });
}

/** POST /v1/catalog  { server: {id,url,name,kind}, titles: UpTitle[] }  (≤ 200 titles per call) */
async function putCatalog(req: Request, env: Env) {
  const ip = clientIp(req);
  if (await limited(env, 'cat:' + (await sha((env.SALT ?? '') + ip)), 120, 3600)) return err(429, 'Too many uploads');
  const text = await req.text();
  if (text.length > 4_000_000) return err(413, 'Too large');
  const body = JSON.parse(text) as { server?: { id?: string; url?: string; name?: string; kind?: string }; titles?: UpTitle[] };
  const sv = body.server ?? {};
  const url = typeof sv.url === 'string' ? normalizeUrl(stripSecrets(sv.url)) : '';
  if (!url || !isAllowedServerUrl(url) || !KINDS.has(String(sv.kind))) return err(400, 'Bad server');
  const id = await serverIdFor(url);
  const host = new URL(url).hostname.toLowerCase();
  const name = cleanText(sv.name, 80) || host;
  // the server joins the directory if nobody added it yet (still needs 2 people to be "verified")
  await env.DB.prepare('INSERT OR IGNORE INTO servers (id, url, kind, name, status, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, url, sv.kind, name, 'pending', Date.now()).run();
  // links must point at THIS server (or a private BDIX address) — nothing else gets in
  const okUrl = (u: unknown) => {
    try {
      const x = new URL(String(u));
      return (x.protocol === 'http:' || x.protocol === 'https:') && (x.hostname.toLowerCase() === host || isPrivateIPv4(x.hostname) || (env.DEV_LOOPBACK === '1' && x.hostname === '127.0.0.1'));
    } catch {
      return false;
    }
  };
  // only real videos: a URL with a non-video extension (a site's .js/.ts/.css …) is not a movie
  const VIDEO = /\.(mkv|mp4|m4v|avi|mov|wmv|flv|webm|mpg|mpeg|vob|m2ts|3gp|ts|m3u8)$/i;
  const playable = (f: { url: string; size?: unknown }) => {
    const path = decodeURIComponent(new URL(String(f.url)).pathname);
    if (/node_modules|\/(js|css|assets|vendor|dist)\//i.test(path)) return false;
    const ext = /\.[a-z0-9]{1,5}$/i.exec(path)?.[0];
    if (!ext) return true; // Jellyfin/Emby stream links have no extension
    if (!VIDEO.test(path)) return false;
    return ext.toLowerCase() !== '.ts' || Number(f.size) > 20_000_000;
  };
  const files = (fs: unknown) =>
    (Array.isArray(fs) ? fs : [])
      .filter((f) => f && okUrl(f.url))
      .filter((f) => {
        try {
          return playable(f);
        } catch {
          return false;
        }
      })
      .slice(0, 6)
      .map((f) => ({
        url: String(f.url),
        name: cleanText(f.name, 200),
        size: Number(f.size) || undefined,
        quality: f.quality ? cleanText(f.quality, 10) : undefined,
        format: ['hls', 'file', 'dash', 'web'].includes(f.format) ? f.format : undefined,
        subs: Array.isArray(f.subs) ? f.subs.filter((x: { url: unknown }) => okUrl(x?.url)).slice(0, 4).map((x: { url: string; label: unknown }) => ({ url: String(x.url), label: cleanText(x.label, 30) })) : undefined,
      }));
  const now = Date.now();
  const stmts: D1PreparedStatement[] = [];
  let n = 0;
  for (const t of (body.titles ?? []).slice(0, 200)) {
    const key = cleanText(t.key, 200);
    if (!key || !t.title) continue;
    const st = t.streams ?? ({} as StreamSource);
    const stream: StreamSource = {
      serverName: name,
      files: files(st.files),
      episodes: Array.isArray(st.episodes) ? st.episodes.slice(0, 150).map((e) => ({ season: Number(e.season) || 1, episode: Number(e.episode) || 1, title: cleanText(e.title, 120), files: files(e.files).slice(0, 2) })).filter((e) => e.files.length) : undefined,
    };
    if (!stream.files.length && !stream.episodes?.length) continue;
    const type = t.type === 'series' ? 'series' : 'movie';
    const cats = [...(t.categories ?? []), ...(t.tags ?? [])].slice(0, 14).map((c) => cleanText(c, 30));
    const meta = cleanMeta(t.meta);
    const poster = typeof t.poster === 'string' && /^https?:\/\//.test(t.poster) ? t.poster.slice(0, 500) : null;
    stmts.push(
      env.DB.prepare(
        `INSERT INTO addon_titles (key, type, title, year, poster, meta, cats, quality, added, hits, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET title = excluded.title, year = excluded.year, poster = COALESCE(addon_titles.poster, excluded.poster),
           meta = COALESCE(excluded.meta, addon_titles.meta), cats = excluded.cats, quality = excluded.quality,
           added = MAX(COALESCE(addon_titles.added, 0), COALESCE(excluded.added, 0)), hits = MAX(addon_titles.hits, excluded.hits), updated = excluded.updated
         WHERE addon_titles.updated < excluded.updated - 86400000 OR addon_titles.title IS NOT excluded.title OR addon_titles.cats IS NOT excluded.cats
           OR addon_titles.quality IS NOT excluded.quality OR excluded.added > addon_titles.added
           OR (addon_titles.meta IS NULL AND excluded.meta IS NOT NULL) OR (addon_titles.poster IS NULL AND excluded.poster IS NOT NULL)`,
      ).bind(key, type, cleanText(t.title, 200), Number(t.year) || null, poster, meta ? JSON.stringify(meta) : null, '|' + cats.join('|') + '|', t.quality ? cleanText(t.quality, 10) : null, Number(t.addedAt) || (Number(t.year) ? Date.UTC(Number(t.year), 0, 1) : 0), Number(t.hits) || 0, now),
    );
    stmts.push(
      env.DB.prepare(
        `INSERT INTO addon_streams (key, server_id, data, updated) VALUES (?, ?, ?, ?)
         ON CONFLICT(key, server_id) DO UPDATE SET data = excluded.data, updated = excluded.updated
         WHERE addon_streams.data IS NOT excluded.data OR addon_streams.updated < excluded.updated - 86400000`,
      ).bind(key, id, JSON.stringify(stream), now),
    );
    n++;
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true, server: id, count: n });
}

interface TitleRow {
  key: string;
  type: 'movie' | 'series';
  title: string;
  year: number | null;
  poster: string | null;
  meta: string | null;
  cats: string;
  quality: string | null;
  added: number;
  hits: number;
}
const rowToTitle = (r: TitleRow): Title => ({
  key: r.key,
  title: r.title,
  year: r.year ?? undefined,
  type: r.type,
  poster: r.poster ?? undefined,
  posterCandidates: [],
  addedAt: r.added,
  categories: r.cats.split('|').filter(Boolean),
  tags: [],
  quality: r.quality ?? undefined,
  hits: r.hits,
  sources: [],
  meta: r.meta ? JSON.parse(r.meta) : undefined,
});

// servers that are known NOT to work from this ISP (tried, never succeeded)
const BLOCKED = `SELECT server_id FROM reach WHERE asn = ?1 AND ok = 0 AND fail > 0`;

/** tt1234567[:s:e] → Janala title key: by stored IMDb id, else by Cinemeta's name + year */
async function imdbToKey(env: Env, id: string, type: string): Promise<{ key: string; season?: number; episode?: number } | null> {
  const m = /^(tt\d+)(?::(\d+):(\d+))?$/.exec(id);
  if (!m) return null;
  const [, tt, s, e] = m;
  const ep = s ? { season: Number(s), episode: Number(e) } : {};
  const hit = await env.DB.prepare("SELECT key FROM addon_titles WHERE type = ?1 AND json_extract(meta, '$.imdbId') = ?2 LIMIT 1").bind(type, tt).first<{ key: string }>();
  if (hit) return { key: hit.key, ...ep };
  try {
    const r = await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${tt}.json`, { cf: { cacheTtl: 86400, cacheEverything: true } } as RequestInit);
    const meta = ((await r.json()) as { meta?: { name?: string; releaseInfo?: string; year?: string } }).meta;
    if (!meta?.name) return null;
    const y = Number(/\d{4}/.exec(meta.releaseInfo ?? meta.year ?? '')?.[0]) || undefined;
    const keys = [titleKey(meta.name, y, type), ...(y ? [titleKey(meta.name, y - 1, type), titleKey(meta.name, y + 1, type)] : []), titleKey(meta.name, undefined, type)];
    const q = await env.DB.prepare(`SELECT key FROM addon_titles WHERE key IN (${keys.map(() => '?').join(',')})`).bind(...keys).all<{ key: string }>();
    const found = keys.find((k) => q.results?.some((x) => x.key === k));
    return found ? { key: found, ...ep } : null;
  } catch {
    return null;
  }
}

const TV_GROUPS = ['Bangla', 'News', 'Sports', 'Hindi', 'Movies', 'Kids', 'Music', 'English', 'Islamic', 'Documentary'];
const TV_MATCH: Record<string, string[]> = {
  Bangla: ['bangla', 'bangladesh', 'bengali', 'bd'],
  News: ['news'],
  Sports: ['sport', 'cricket', 'football'],
  Hindi: ['hindi', 'india'],
  Movies: ['movie', 'cinema', 'film'],
  Kids: ['kid', 'cartoon', 'child'],
  Music: ['music', 'song'],
  English: ['english', 'usa', 'uk', 'international'],
  Islamic: ['islam', 'religio', 'quran'],
  Documentary: ['docu', 'discovery', 'geo', 'nature', 'infotainment'],
};

/** Live TV catalog/meta/stream: channels merged by name across servers; servers known to fail on the viewer's ISP left out */
async function liveTv(env: Env, asn: number, resource: string, id: string, rawExtra: string | undefined, headers: Record<string, string>, origin: string) {
  const ok = `c.server_id NOT IN (${BLOCKED})`;
  const toMeta = (r: { slug: string; name: string; logo: string | null; grp: string | null }) => ({
    id: 'janalatv:' + r.slug,
    type: 'tv',
    name: r.name,
    poster: r.logo ?? `${origin}/v1/tvposter/${encodeURIComponent(r.name)}.svg`,
    logo: r.logo ?? undefined,
    background: `${origin}/v1/tvposter/${encodeURIComponent(r.name)}.svg`,
    posterShape: 'square',
    genres: r.grp ? [r.grp] : undefined,
    description: 'BDIX live TV · জানালা',
  });
  if (resource === 'catalog') {
    const extra = parseExtra(rawExtra);
    const skip = Math.min(Math.max(0, Number(extra.skip) || 0), 3000);
    const where = [ok];
    const args: (string | number)[] = [asn];
    if (extra.search) {
      args.push(`%${extra.search.trim().slice(0, 40)}%`);
      where.push(`c.name LIKE ?${args.length}`);
    }
    if (extra.genre && TV_MATCH[extra.genre]) {
      const ors = TV_MATCH[extra.genre].map((w) => {
        args.push(`%${w}%`);
        return `lower(COALESCE(c.grp,'') || ' ' || c.name) LIKE ?${args.length}`;
      });
      where.push(`(${ors.join(' OR ')})`);
    }
    args.push(skip);
    const rows = await env.DB.prepare(
      `SELECT c.slug, MAX(c.name) AS name, MAX(c.logo) AS logo, MAX(c.grp) AS grp, COUNT(*) AS n FROM addon_channels c WHERE ${where.join(' AND ')}
       GROUP BY c.slug ORDER BY (MAX(c.grp) LIKE '%bangla%' OR MAX(c.grp) LIKE '%bangladesh%') DESC, n DESC, name LIMIT 100 OFFSET ?${args.length}`,
    )
      .bind(...args)
      .all<{ slug: string; name: string; logo: string | null; grp: string | null }>();
    return json({ metas: (rows.results ?? []).map(toMeta) }, 200, headers);
  }
  const slug = id.startsWith('janalatv:') ? id.slice(9) : '';
  if (!slug) return json(resource === 'meta' ? { meta: null } : { streams: [] });
  const rows = await env.DB.prepare(
    `SELECT c.slug, c.name, c.logo, c.grp, c.url, s.name AS server, COALESCE(r.ok, 0) AS rok FROM addon_channels c
     JOIN servers s ON s.id = c.server_id LEFT JOIN reach r ON r.server_id = c.server_id AND r.asn = ?1
     WHERE c.slug = ?2 AND ${ok} ORDER BY rok DESC, c.updated DESC LIMIT 6`,
  )
    .bind(asn, slug)
    .all<{ slug: string; name: string; logo: string | null; grp: string | null; url: string; server: string }>();
  const list = rows.results ?? [];
  if (!list.length) return json(resource === 'meta' ? { meta: null } : { streams: [] });
  if (resource === 'meta') return json({ meta: toMeta(list[0]) }, 200, headers);
  return json({ streams: list.map((r) => ({ name: 'জানালা\nLIVE', title: `${r.server}\n${r.name}`, url: r.url, behaviorHints: { notWebReady: true } })) }, 200, headers);
}

/** A tidy square tile for channels without a logo: name on a colour picked from the name */
function tvPoster(name: string) {
  const n = name.slice(0, 40);
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const esc = n.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const words = esc.split(/\s+/);
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last && (last + ' ' + w).length <= 12) lines[lines.length - 1] = last + ' ' + w;
    else lines.push(w);
  }
  const shown = lines.slice(0, 3);
  const size = shown.some((l) => l.length > 9) ? 40 : 52;
  const y0 = 256 - ((shown.length - 1) * size * 1.15) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,32%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},70%,14%)"/></linearGradient></defs><rect width="512" height="512" rx="64" fill="url(#g)"/><circle cx="440" cy="72" r="14" fill="#e50914"/><text x="402" y="80" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#fff" text-anchor="end">LIVE</text>${shown
    .map((l, i) => `<text x="256" y="${y0 + i * size * 1.15}" font-family="Arial,'Noto Sans Bengali',sans-serif" font-size="${size}" font-weight="800" fill="#fff" text-anchor="middle" dominant-baseline="middle">${l}</text>`)
    .join('')}<text x="256" y="470" font-family="Arial,sans-serif" font-size="22" fill="rgba(255,255,255,.6)" text-anchor="middle">জানালা · BDIX</text></svg>`;
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*' } });
}

async function stremioOnline(req: Request, env: Env, path: string) {
  const { asn } = cf(req);
  const man0 = manifest({
    id: 'net.janala.bdix',
    version: '1.3.0',
    name: 'জানালা · BDIX',
    description: 'বাংলাদেশের BDIX FTP সার্ভারের নতুন মুভি ও সিরিজ — আপনার ISP-তে যেগুলো চলে। Movies & series from Bangladesh BDIX FTP servers that work on your ISP. Shared by Janala users.',
    logo: 'https://janala.janala-bd.workers.dev/icon.svg',
  });
  // streams also for IMDb ids (tt…): Janala links show up on any movie/series page in Stremio
  const man = {
    ...man0,
    // proves to stremio-addons.net that this addon's listing belongs to the Janala developer (public, not a secret)
    stremioAddonsConfig: {
      issuer: 'https://stremio-addons.net',
      signature:
        'eyJhbGciOiJkaXIiLCJlbmMiOiJBMTI4Q0JDLUhTMjU2In0..Rsu8zWa90zykSUEahGk6uw.n91YsP92dVWFey3gYIAbR9W3_0htvQoqVcSj--w6_WD_gBlk5HYOWXWikR-NgGt4G0OAR9bU_LnfhTLVPNaqShoVxo6XPeeqbyDLs3YtZZ6B7dztsR-nSr0ZDToOCSHh.4EFkhvchpPb31nS6LrmNKw',
    },
    types: ['movie', 'series', 'tv'],
    idPrefixes: ['janala:', 'janalatv:', 'tt'],
    resources: [
      'catalog',
      { name: 'meta', types: ['movie', 'series', 'tv'], idPrefixes: ['janala:', 'janalatv:'] },
      { name: 'stream', types: ['movie', 'series', 'tv'], idPrefixes: ['janala:', 'janalatv:', 'tt'] },
    ],
    catalogs: [
      { type: 'tv', id: 'janala-tv', name: 'জানালা · লাইভ টিভি', extra: [{ name: 'search', isRequired: false }, { name: 'genre', isRequired: false, options: TV_GROUPS }, { name: 'skip', isRequired: false }] },
      ...man0.catalogs,
    ],
  };
  const headers = { 'Cache-Control': 'private, max-age=300' };
  if (path === '/manifest.json') {
    // the live TV catalog only appears once Janala users have shared some channels
    const hasTv = await env.DB.prepare('SELECT 1 FROM addon_channels LIMIT 1').first().catch(() => null);
    const out = hasTv
      ? { ...man, description: 'বাংলাদেশের BDIX সার্ভারের নতুন মুভি, সিরিজ ও লাইভ টিভি — আপনার ISP-তে যেগুলো চলে। Movies, series & live TV from Bangladesh BDIX servers that work on your ISP. Shared by Janala users.' }
      : { ...man, catalogs: man.catalogs.filter((c) => c.type !== 'tv') };
    return json(out, 200, { 'Cache-Control': 'public, max-age=300' });
  }
  const m = /^\/(catalog|meta|stream)\/(movie|series|tv)\/([^/]+?)(?:\/([^/]+))?\.json$/.exec(path);
  if (!m) return err(404, 'Not found');
  const [, resource, type, rawId, rawExtra] = m;
  const id = decodeURIComponent(rawId);
  if (type === 'tv') return liveTv(env, asn, resource, id, rawExtra, headers, new URL(req.url).origin);

  if (resource === 'catalog') {
    const extra = parseExtra(rawExtra);
    const skip = Math.min(Math.max(0, Number(extra.skip) || 0), 2000);
    const where = ['t.type = ?2', `EXISTS (SELECT 1 FROM addon_streams s WHERE s.key = t.key AND s.server_id NOT IN (${BLOCKED}))`];
    const args: (string | number)[] = [asn, type];
    if (extra.genre) {
      args.push(`%|${extra.genre === '4K' ? '2160p' : extra.genre}|%`);
      where.push(extra.genre === '4K' ? `(t.quality = '2160p' OR t.cats LIKE ?${args.length})` : `t.cats LIKE ?${args.length}`);
    }
    if (extra.search) {
      args.push(`%${extra.search.trim().slice(0, 60)}%`);
      where.push(`t.title LIKE ?${args.length}`);
    }
    const order = id === 'janala-trending' ? 't.hits DESC, t.added DESC' : 't.added DESC';
    args.push(skip);
    const rows = await env.DB.prepare(`SELECT t.* FROM addon_titles t WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 100 OFFSET ?${args.length}`)
      .bind(...args)
      .all<TitleRow>();
    return json({ metas: (rows.results ?? []).map((r) => toMeta(rowToTitle(r))) }, 200, headers);
  }

  const p = /^tt\d+/.test(id) && resource === 'stream' ? await imdbToKey(env, id, type) : parseId(id);
  if (!p) return json(resource === 'meta' ? { meta: null } : { streams: [] });
  const row = await env.DB.prepare('SELECT * FROM addon_titles WHERE key = ?').bind(p.key).first<TitleRow>();
  if (!row) return json(resource === 'meta' ? { meta: null } : { streams: [] });
  // links from servers that work on this ISP first, unknown ones after, known-bad ones left out
  const srows = await env.DB.prepare(
    `SELECT s.data, COALESCE(r.ok, 0) AS ok FROM addon_streams s LEFT JOIN reach r ON r.server_id = s.server_id AND r.asn = ?2
     WHERE s.key = ?1 AND s.server_id NOT IN (${BLOCKED.replace('?1', '?2')}) ORDER BY ok DESC, s.updated DESC LIMIT 8`,
  )
    .bind(p.key, asn)
    .all<{ data: string }>();
  const sources: StreamSource[] = (srows.results ?? []).map((x) => JSON.parse(x.data));
  const t = rowToTitle(row);

  if (resource === 'meta') {
    const meta = toMeta(t);
    if (t.type === 'series') {
      const seen = new Map<string, { season: number; episode: number; title: string }>();
      for (const s of sources) for (const e of s.episodes ?? []) if (!seen.has(`${e.season}:${e.episode}`)) seen.set(`${e.season}:${e.episode}`, e);
      const released = new Date(t.addedAt || Date.now()).toISOString();
      meta.videos = [...seen.values()]
        .sort((a, b) => a.season - b.season || a.episode - b.episode)
        .map((e) => ({ id: `${stremioId(t.key)}:${e.season}:${e.episode}`, title: e.title && e.title !== t.title && !/^S\d+\s*E\d+$/i.test(e.title) ? e.title : `Episode ${e.episode}`, season: e.season, episode: e.episode, released }));
      // a "series" whose server lists plain files (no episode numbers): one playable entry
      if (!meta.videos.length && sources.some((s) => s.files.length)) meta.videos = [{ id: `${stremioId(t.key)}:1:1`, title: t.title, season: 1, episode: 1, released }];
    }
    return json({ meta }, 200, headers);
  }
  return json({ streams: toStreams(sources, p.season, p.episode) }, 200, headers);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    netPolicy.allowLoopback = env.DEV_LOOPBACK === '1'; // local testing only
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, '') || '/';
    try {
      await ensureSchema(env);
      if (p === '/' ) return json({ name: 'Janala directory', docs: 'https://github.com/shamim0183/janala' });
      if (p === '/v1/whoami' && req.method === 'GET') return json(cf(req), 200, { 'Cache-Control': 'private, max-age=600' });
      if (p === '/v1/servers' && req.method === 'GET') return await listServers(env);
      if (p === '/v1/servers' && req.method === 'POST') return await addServer(req, env);
      if (p === '/v1/reach' && req.method === 'POST') return await reportReach(req, env);
      if (p === '/v1/report' && req.method === 'POST') return await report(req, env);
      if (p === '/v1/meta' && req.method === 'GET') return await meta(req, env);
      if (p === '/v1/trending' && req.method === 'GET') return await trending(env);
      if (p === '/v1/pair' && req.method === 'POST') return await newPair(req, env);
      if (p === '/v1/catalog' && req.method === 'POST') return await putCatalog(req, env);
      if (p === '/v1/channels' && req.method === 'POST') return await putChannels(req, env);
      if (p.startsWith('/v1/tvposter/')) return tvPoster(decodeURIComponent(p.slice(13).replace(/\.svg$/, '')));
      if (p.startsWith('/stremio/')) return await stremioOnline(req, env, url.pathname.slice(8));
      const pm = p.match(/^\/(v1\/)?pair\/(\d{6})$/);
      if (pm && pm[1] && req.method === 'GET') return await getPair(env, pm[2]);
      if (pm && !pm[1] && req.method === 'GET') return pairPage(pm[2]);
      if (pm && !pm[1] && req.method === 'POST') return await setPair(req, env, pm[2]);
      if (p === '/v1/reviews' && req.method === 'GET') return await listReviews(env);
      if (p === '/v1/reviews' && req.method === 'POST') return await addReview(req, env);
      if (p === '/v1/hello' && req.method === 'POST') return await hello(req, env);
      if (p.startsWith('/v1/admin/')) return await admin(req, env, p);
      return err(404, 'Not found');
    } catch (e) {
      return err(400, e instanceof Error ? e.message : 'Bad request');
    }
  },
  async scheduled(_e: ScheduledEvent, env: Env) {
    await ensureSchema(env);
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rate WHERE reset < ?').bind(Math.floor(now / 1000)),
      env.DB.prepare('DELETE FROM pairs WHERE created < ?').bind(now - 3600_000),
      env.DB.prepare('DELETE FROM active WHERE day < ?').bind(new Date(now - 90 * 86400_000).toISOString().slice(0, 10)),
    ]);
  },
};
