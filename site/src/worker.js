// Janala site: static files come straight from Workers assets. This worker only runs for paths
// that aren't a file — big downloads stored in parts (see scripts/make-site.mjs) are joined here.
const TYPES = { apk: 'application/vnd.android.package-archive', zip: 'application/zip' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/download\/([\w.-]+\.(apk|zip|wgt|ipk))$/);
    if (m) {
      const info = await env.ASSETS.fetch(new URL(`/download/parts/${m[1]}.json`, url));
      if (info.ok) {
        const { size, parts } = await info.json();
        const headers = {
          'content-type': TYPES[m[2]],
          'content-length': String(size),
          'content-disposition': `attachment; filename="${m[1]}"`,
          'cache-control': 'no-cache',
        };
        if (request.method === 'HEAD') return new Response(null, { headers });
        const { readable, writable } = new FixedLengthStream(size);
        (async () => {
          for (let i = 0; i < parts; i++) {
            const r = await env.ASSETS.fetch(new URL(`/download/parts/${m[1]}.${i}`, url));
            await r.body.pipeTo(writable, { preventClose: i < parts - 1 });
          }
        })().catch((e) => writable.abort(e));
        return new Response(readable, { headers });
      }
    }
    return env.ASSETS.fetch(request);
  },
};
