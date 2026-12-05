/** Picks the HTTP client that can read BDIX servers on this platform. */
import { CapacitorHttp } from '@capacitor/core';
import { fetchClient, MAX_BODY, type HttpClient, type HttpResponse } from '@janala/core';
import { platform } from './platform';
import { settings } from './settings';

const nativeClient: HttpClient = async (req) => {
  const res = await CapacitorHttp.request({
    url: req.url,
    method: req.method ?? 'GET',
    headers: req.headers,
    data: req.body,
    responseType: 'text',
    connectTimeout: req.timeoutMs ?? 15000,
    readTimeout: req.timeoutMs ?? 15000,
  });
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(res.headers ?? {})) headers[k.toLowerCase()] = String(v);
  return { status: res.status, url: res.url || req.url, headers, text: typeof res.data === 'string' ? res.data : JSON.stringify(res.data) };
};

/** XMLHttpRequest client with a real timeout/abort (old TV engines). */
const xhrClient: HttpClient = (req) =>
  new Promise((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open(req.method ?? 'GET', req.url, true);
    x.timeout = req.timeoutMs ?? 15000;
    for (const [k, v] of Object.entries(req.headers ?? {})) {
      try {
        x.setRequestHeader(k, v);
      } catch {
        /* header not allowed */
      }
    }
    x.onload = () => {
      const headers: Record<string, string> = {};
      for (const line of x.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
        const i = line.indexOf(':');
        if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
      const text = req.method === 'HEAD' ? '' : (x.responseText || '').slice(0, MAX_BODY);
      ok({ status: x.status, url: x.responseURL || req.url, headers, text });
    };
    x.onerror = () => fail(new Error('Network error'));
    x.ontimeout = () => fail(new Error('Timeout'));
    x.onabort = () => fail(new Error('Aborted'));
    req.signal?.addEventListener('abort', () => x.abort(), { once: true });
    x.send(req.body ?? null);
  });

/** Hub mode: the PC app fetches for us (works for every TV / phone browser on the same Wi-Fi). */
function hubClient(base = ''): HttpClient {
  return async (req) => {
    const r = await fetch(base + '/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...req, signal: undefined }),
      signal: req.signal,
    });
    if (!r.ok) throw new Error((await r.text()) || 'Hub error ' + r.status);
    return (await r.json()) as HttpResponse;
  };
}

export function httpClient(): HttpClient {
  const s = settings.get();
  if (s.hubUrl) return hubClient(s.hubUrl.replace(/\/+$/, ''));
  switch (platform()) {
    case 'android':
      return nativeClient;
    case 'hub':
      return hubClient();
    case 'tizen':
    case 'webos':
      // packaged TV apps may read other servers directly; XHR (not fetch) because old TV engines can't
      // really cancel a fetch: a dead server would keep its connection open and slow everything else
      return xhrClient;
    default:
      return fetchClient;
  }
}

/** Can this platform read BDIX servers at all? (a plain hosted website cannot) */
export function canBrowseServers(): boolean {
  return platform() !== 'web' || !!settings.get().hubUrl;
}
