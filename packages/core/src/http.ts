/**
 * Platform-independent HTTP. BDIX servers send no CORS headers, so each platform
 * plugs in a client that can read cross-origin responses:
 *  - Android / Android TV : CapacitorHttp (native)
 *  - Hub (PC / any TV browser): the Hub's /proxy endpoint
 *  - Node (tests, CLI)     : global fetch
 */
export interface HttpRequest {
  url: string;
  method?: 'GET' | 'POST' | 'HEAD';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface HttpResponse {
  status: number;
  /** final URL after redirects */
  url: string;
  headers: Record<string, string>;
  text: string;
}

export type HttpClient = (req: HttpRequest) => Promise<HttpResponse>;

/** Maximum body we ever read (protects low-memory TVs from huge/malicious pages). */
export const MAX_BODY = 8 * 1024 * 1024;

export const fetchClient: HttpClient = async (req) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), req.timeoutMs ?? 15000);
  req.signal?.addEventListener('abort', () => ctrl.abort(), { once: true });
  try {
    const res = await fetch(req.url, {
      method: req.method ?? 'GET',
      headers: req.headers,
      body: req.body,
      redirect: 'follow',
      signal: ctrl.signal,
    });
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
    let text = '';
    if (req.method !== 'HEAD') {
      text = await res.text();
      if (text.length > MAX_BODY) text = text.slice(0, MAX_BODY);
    }
    return { status: res.status, url: res.url || req.url, headers, text };
  } finally {
    clearTimeout(timer);
  }
};

export interface Ctx {
  http: HttpClient;
  /** optional logger */
  log?: (...a: unknown[]) => void;
}

export async function getText(ctx: Ctx, url: string, init: Partial<HttpRequest> = {}): Promise<HttpResponse> {
  const res = await ctx.http({ url, ...init });
  if (res.status >= 400) throw new HttpError(res.status, url);
  return res;
}

export async function getJson<T = unknown>(ctx: Ctx, url: string, init: Partial<HttpRequest> = {}): Promise<T> {
  const res = await getText(ctx, url, init);
  return safeJson<T>(res.text);
}

export function safeJson<T>(text: string): T {
  const t = text.trim();
  if (!t.startsWith('{') && !t.startsWith('[')) throw new Error('Not JSON');
  return JSON.parse(t) as T;
}

export class HttpError extends Error {
  constructor(public status: number, public url: string) {
    super(`HTTP ${status} for ${url}`);
  }
}

/** Run async jobs with a concurrency limit. */
export async function pool<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>, signal?: AbortSignal) {
  let i = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (i < items.length) {
      if (signal?.aborted) return;
      const idx = i++;
      try {
        await fn(items[idx], idx);
      } catch {
        /* one failing request must never kill a whole scan */
      }
    }
  });
  await Promise.all(workers);
}
