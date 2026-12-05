/** URL helpers + safety rules shared by the app, the Hub and the community directory. */

const SECRET_PARAMS = ['session', 'sess', 'token', 'api_key', 'apikey', 'key', 'auth', 'password', 'pass', 'sid', 'phpsessid', 'x-emby-token'];

/** Remove credentials & personal session tokens from a URL (used before sharing). */
export function stripSecrets(raw: string): string {
  const u = new URL(raw);
  u.username = '';
  u.password = '';
  for (const k of [...u.searchParams.keys()]) {
    if (SECRET_PARAMS.includes(k.toLowerCase())) u.searchParams.delete(k);
  }
  u.hash = '';
  return u.toString();
}

/**
 * Does this link carry something personal or short-lived (session, token, signature, expiry)?
 * Such links stop working within minutes and must never be shared (same rule as the directory).
 */
export function hasPersonalToken(raw: string): boolean {
  try {
    const u = new URL(raw);
    return !!u.username || !!u.password || /token|sess|auth|key|exp|sig/i.test(u.search);
  } catch {
    return true;
  }
}

/** Read a personal session token out of a pasted URL (ICC style ?session=...). */
export function extractSession(raw: string): string | undefined {
  try {
    const u = new URL(raw);
    for (const k of ['session', 'sess', 'sid', 'token']) {
      const v = u.searchParams.get(k);
      if (v && /^[A-Za-z0-9_-]{8,256}$/.test(v)) return v;
    }
  } catch {
    /* ignore */
  }
  return undefined;
}

/** Normalise user input: adds http://, trims, keeps path, drops hash. */
export function normalizeUrl(input: string): string {
  let s = input.trim();
  if (!s) throw new Error('Empty URL');
  if (!/^[a-z]+:\/\//i.test(s)) s = 'http://' + s;
  const u = new URL(s);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http/https are supported');
  u.hash = '';
  u.hostname = u.hostname.toLowerCase();
  if (!u.pathname) u.pathname = '/';
  return u.toString();
}

export function origin(url: string): string {
  return new URL(url).origin + '/';
}

export function resolve(base: string, href: string): string {
  return new URL(href, base).toString();
}

export function isIPv4(host: string): boolean {
  return /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(host) && host.split('.').every((p) => +p <= 255);
}

/** RFC1918 + CGNAT(100.64/10) — where almost every BDIX server lives. */
export function isPrivateIPv4(host: string): boolean {
  if (!isIPv4(host)) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Development / test switch: allow 127.0.0.1 so the mock servers can be used. Never enable in production. */
export const netPolicy = { allowLoopback: false };

/** Addresses that must never be fetched (loopback, link-local/cloud metadata, multicast...). */
export function isForbiddenHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (netPolicy.allowLoopback && (h === '127.0.0.1' || h === 'localhost')) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h === '0.0.0.0' || h === '::' || h === '::1') return true;
  if (h.endsWith('.internal') || h === 'metadata.google.internal') return true;
  if (isIPv4(h)) {
    const [a, b] = h.split('.').map(Number);
    if (a === 127 || a === 0 || (a === 169 && b === 254) || a >= 224) return true;
  }
  if (h.includes(':')) {
    // IPv6 literals: allow only unique-local fc00::/7 ; block everything else to be safe
    if (!/^f[cd][0-9a-f]{2}:/i.test(h)) return true;
  }
  return false;
}

/**
 * Is this a URL a BDIX media server could plausibly live on?
 * Private IPs are allowed, and so are normal domains (many BDIX servers use
 * public domains that resolve to BDIX-only IPs, e.g. cineplexbd.net).
 */
export function isAllowedServerUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (isForbiddenHost(u.hostname)) return false;
    if (u.port && !/^\d{2,5}$/.test(u.port)) return false;
    if (raw.length > 512) return false;
    return isPrivateIPv4(u.hostname) || /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) || isIPv4(u.hostname) || (netPolicy.allowLoopback && u.hostname === 'localhost');
  } catch {
    return false;
  }
}

/** Small, fast, dependency-free 32-bit FNV-1a hash → base36 id. */
export function hashId(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function serverIdFor(url: string): string {
  const u = new URL(stripSecrets(normalizeUrl(url)));
  return hashId(u.host + u.pathname.replace(/\/+$/, ''));
}

export function decodeName(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Last path segment of a URL, decoded, without trailing slash. */
export function baseName(url: string): string {
  const p = new URL(url).pathname.replace(/\/+$/, '');
  return decodeName(p.slice(p.lastIndexOf('/') + 1));
}

export const VIDEO_EXT = /(?<!\.d)\.(mkv|mp4|m4v|avi|mov|wmv|webm|ts|m2ts|mpg|mpeg|flv|3gp)$/i;
export const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
