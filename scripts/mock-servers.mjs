/**
 * Local copies of the real BDIX server types (same HTML/JSON shapes recorded in
 * docs/server-research.md). Used by the test-suite and for UI development without
 * being on a BDIX network:   npm run mock   → prints the URLs to add in the app.
 */
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';

const now = Date.parse('2026-11-30T10:00:00Z');
const day = 864e5;

// ── h5ai tree (DhakaFlix style) ──────────────────────────────────────────────
const tree = {
  'DHAKA-FLIX-14/': {
    'English Movies (1080p)/': {
      '(2025) 1080p/': {
        'Death of a Unicorn (2025) 1080p [Dual Audio]/': {
          'a_AL_.jpg': 137236,
          'Death of a Unicorn (2025) 1080p BluRay x265 HEVC ESub [Dual Audio][Hindi 5.1+English 5.1] -HDHub.mkv': 1970292725,
        },
        'Avatar-Fire and Ash (2025) 1080p [Dual Audio]/': { 'a_AL_.jpg': 1, 'Avatar Fire and Ash (2025) 1080p WEB-DL.mkv': 3e9 },
      },
      '(2024) 1080p/': { 'Dune Part Two (2024) 1080p/': { 'a_AL_.jpg': 1, 'Dune.Part.Two.2024.1080p.BluRay.x264.mkv': 4e9 } },
    },
    'KOREAN TV & WEB Series/': {
      '18 Again (TV Series 2020) 720p [Dual Audio]/': {
        'a_AL_.jpg': 1,
        'Season 1/': {
          '18 Again S01E01  720p AMZN WEBRip x265 HEVC ESub [Dual Audio][Hindi 2.0+Korean 2.0] -MsMod.mkv': 404455447,
          '18 Again S01E02  720p AMZN WEBRip x265 HEVC ESub [Dual Audio][Hindi 2.0+Korean 2.0] -MsMod.mkv': 410491063,
        },
      },
    },
    'Software/': { 'setup.exe': 1 },
  },
};
// a bigger demo library for UI development (real titles, fake files)
const DEMO = {
  'Hindi Movies/': ['Jailer 2 (2026)', 'Dhurandhar The Revenge (2026)', 'Ramayana Rise of a Legend (2026)', 'Bhooth Bangla (2026)', 'Pathaan (2023)', 'Jawan (2023)', 'Animal (2023)', 'Stree 2 (2024)', 'Pushpa 2 The Rule (2024)', '3 Idiots (2009)'],
  'Kolkata Bangla Movies/': ['Raghu Dakat (2025)', 'Khadaan (2024)', 'Bohurupi (2024)', 'Padatik (2024)', 'Toofan (2024)', 'Hawa (2022)', 'Aynabaji (2016)', 'Monpura (2009)'],
  'Animation Movies/': ['Zootopia 2 (2025)', 'Inside Out 2 (2024)', 'Moana 2 (2024)', 'The Wild Robot (2024)', 'Kung Fu Panda 4 (2024)', 'Spider-Man Across the Spider-Verse (2023)', 'Coco (2017)', 'Toy Story 4 (2019)'],
  'SOUTH INDIAN MOVIES/Hindi Dubbed/': ['Kantara Chapter 1 (2025)', 'Coolie (2025)', 'Kalki 2898 AD (2024)', 'Leo (2023)', 'Salaar (2023)', 'KGF Chapter 2 (2022)', 'RRR (2022)', 'Vikram (2022)'],
  'English Movies/': ['Avengers Doomsday (2026)', 'Superman (2025)', 'F1 (2025)', 'Mission Impossible The Final Reckoning (2025)', 'Oppenheimer (2023)', 'Interstellar (2014)', 'The Dark Knight (2008)', 'Inception (2010)', 'Gladiator II (2024)', 'Deadpool and Wolverine (2024)'],
  'TV-WEB-Series/': ['Stranger Things (TV Series 2016) 720p', 'Panchayat (TV Series 2020) 1080p', 'The Last of Us (TV Series 2023) 1080p', 'Squid Game (TV Series 2021) 1080p [Dual Audio]', 'Mirzapur (TV Series 2018) 720p', 'Breaking Bad (TV Series 2008) 720p'],
};
let demoAge = 0;
for (const [cat, titles] of Object.entries(DEMO)) {
  const parts = cat.split('/').filter(Boolean);
  let cur = (tree['DHAKA-FLIX-12/'] ??= {});
  for (const p of parts) cur = cur[p + '/'] ??= {};
  for (const t of titles) {
    const series = /TV Series/.test(t);
    cur[t + '/'] = series
      ? { 'a_AL_.jpg': 1, 'Season 1/': { [`${t.split(' (')[0]} S01E01 720p.mkv`]: 4e8, [`${t.split(' (')[0]} S01E02 720p.mkv`]: 4e8 } }
      : { 'a_AL_.jpg': 1, [`${t} 1080p WEB-DL x264 [Dual Audio].mp4`]: 2.2e9, [`${t} 1080p WEB-DL x264 [Dual Audio].eng.srt`]: 900 };
  }
}
const demoTime = (path) => now - (Math.abs([...path].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % 400) * day * 0.5;

/** Colourful SVG "posters" so the UI can be developed offline. */
function svgPoster(title) {
  const hue = [...title].reduce((h, c) => (h * 17 + c.charCodeAt(0)) % 360, 11);
  const words = title.replace(/\(.*$/, '').trim().split(' ');
  const lines = [];
  for (const w of words) (lines.length && (lines[lines.length - 1] + ' ' + w).length < 13 ? (lines[lines.length - 1] += ' ' + w) : lines.push(w));
  const text = lines.slice(0, 4).map((l, i) => `<text x="24" y="${330 + i * 34 - lines.length * 17}" font-family="Arial Black,Arial" font-weight="900" font-size="30" fill="#fff">${l.replace(/&/g, '&amp;')}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},70%,18%)"/></linearGradient></defs><rect width="300" height="450" fill="url(#g)"/><circle cx="240" cy="90" r="120" fill="#fff" opacity=".08"/><rect y="330" width="300" height="120" fill="#000" opacity=".25"/>${text}</svg>`;
}

const mtimes = {
  '/DHAKA-FLIX-14/English Movies (1080p)/(2025) 1080p/Death of a Unicorn (2025) 1080p [Dual Audio]/': now - 2 * day,
  '/DHAKA-FLIX-14/English Movies (1080p)/(2025) 1080p/Avatar-Fire and Ash (2025) 1080p [Dual Audio]/': now - 5 * day,
  '/DHAKA-FLIX-14/English Movies (1080p)/(2024) 1080p/Dune Part Two (2024) 1080p/': now - 300 * day,
  '/DHAKA-FLIX-14/KOREAN TV & WEB Series/18 Again (TV Series 2020) 720p [Dual Audio]/': now - 1 * day,
};

function node(path) {
  let cur = { '': tree };
  cur = tree;
  const parts = path.split('/').filter(Boolean);
  for (const p of parts) {
    const k = cur[p + '/'] !== undefined ? p + '/' : p;
    if (cur[k] === undefined) return undefined;
    cur = cur[k];
  }
  return cur;
}
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

function h5aiServer(req, res, body) {
  const url = new URL(req.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  if (req.method === 'POST') {
    const { items } = JSON.parse(body || '{}');
    const href = decodeURIComponent(items.href);
    const n = node(href);
    if (!n || typeof n !== 'object') return send(res, 404, 'nope');
    // like real h5ai: ancestors + children
    const out = [{ href: '/', time: now, size: null }];
    for (const [k, v] of Object.entries(n)) {
      const full = href + k;
      out.push({ href: enc(full), time: mtimes[full] ?? (full.startsWith('/DHAKA-FLIX-12/') ? demoTime(full) : now - 30 * day), size: typeof v === 'number' ? v : null });
    }
    return send(res, 200, JSON.stringify({ items: out }), 'application/json');
  }
  if (path.endsWith('/a_AL_.jpg')) return send(res, 200, svgPoster(path.split('/').slice(-2)[0]), 'image/svg+xml');
  // optional: MOCK_VIDEO=/path/to/sample.mp4 makes every .mp4 in the tree playable (range requests supported)
  if (/\.srt$/i.test(path) && node(path) !== undefined) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('1\n00:00:01,000 --> 00:00:30,000\nHello from Janala subtitles\n\n2\n00:00:31,000 --> 00:01:00,000\nSecond line\n');
  }
  if (/\.mp4$/i.test(path) && process.env.MOCK_VIDEO && node(path) !== undefined) return sendVideo(req, res, process.env.MOCK_VIDEO);
  const n = node(path);
  if (n === undefined) return send(res, 404, 'not found');
  const links = Object.keys(n).map((k) => `<a href="${enc(path + k)}">${k}</a>`).join('\n');
  send(res, 200, `<html><head><title>index - powered by h5ai v0.29.0</title></head><body>${links}</body></html>`);
}

// ── Apache autoindex (Discovery-like CDS without h5ai) ───────────────────────
function autoindexServer(req, res) {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const pages = {
    '/': [['Movies/', '-', '2026-11-29 08:00']],
    '/Movies/': [['Hindi/', '-', '2026-11-29 08:00'], ['Games/', '-', '2026-11-29 08:00']],
    '/Movies/Hindi/': [['2026/', '-', '2026-11-29 08:00'], ['2019/', '-', '2020-01-01 08:00']],
    '/Movies/Hindi/2026/': [['Blind Game (2026)/', '-', '2026-11-28 21:15']],
    '/Movies/Hindi/2019/': [['War.2019.720p.WEB-DL.Hindi.mkv', '1.2G', '2020-01-01 10:00']],
    '/Movies/Hindi/2026/Blind Game (2026)/': [['poster.jpg', '88K', '2026-11-28 21:15'], ['Blind Game (2026) 1080p WEB-DL.mkv', '2.1G', '2026-11-28 21:15']],
  };
  const rows = pages[p];
  if (!rows) return send(res, 404, 'nf');
  const lines = rows.map(([n, s, d]) => `<a href="${encodeURIComponent(n.replace(/\/$/, ''))}${n.endsWith('/') ? '/' : ''}">${n}</a>                ${d}  ${s}`).join('\n');
  send(res, 200, `<html><head><title>Index of ${p}</title></head><body><h1>Index of ${p}</h1><pre><a href="?C=N;O=D">Name</a>\n<a href="../">Parent Directory</a>\n${lines}</pre></body></html>`);
}

// ── Flussonic LiveTV panel ───────────────────────────────────────────────────
function liveServer(port) {
  return (req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/api/channels')
      return send(
        res,
        200,
        JSON.stringify([
          { id: 'JAMUNA.TV', name: 'JAMUNA TV', logo: '/channel_logo/JAMUNA.TV.png', category: 'Bangla', url: `http://127.0.0.1:${port}/JAMUNA.TV/index.m3u8?session=${Date.now()}&remote=no_check_ip` },
          { id: 'T-SPORTS-HD', name: 'T-SPORTS-HD', logo: '/channel_logo/T-SPORTS-HD.png', category: 'Sports', url: `http://127.0.0.1:${port}/T-SPORTS-HD/index.m3u8?session=${Date.now()}` },
        ]),
        'application/json',
      );
    send(res, 200, `<html><head><title>LiveTV</title></head><body><img src="/channel_logo/JAMUNA.TV.png"></body></html>`);
  };
}

// ── PHP CMS (CinePlex / BAS PLAY) ────────────────────────────────────────────
const card = (id, title, year, extra = '') =>
  `<a href="view.php?id=${id}&h=" class="group"><img src="/uploads/${id}.jpg" alt="${title}" class="poster-aspect"><div>${title}</div><span>${year}</span> ${extra}</a>`;
function cmsServer(vodPort) {
  return (req, res) => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    if (p === '/' || p === '/index.php')
      return send(
        res,
        200,
        `<html><head><title>CinePlex | Largest World</title></head><body>
<a href="/category.php?category=English">English</a><a href="/category.php?category=Hindi">Hindi</a><a href="/tcategory.php?category=Hindi+Shows">Hindi Shows</a>
<a href="http://172.16.50.4/">FTP Server 3</a>
${card(80618, 'Gunmaaster G9', 2026, '2 days ago 410 Hits')}
<script>fetch(\`load_more_movies.php?offset=\${offset}\`)</script></body></html>`,
      );
    if (p === '/load_more_movies.php') {
      const off = +u.searchParams.get('offset');
      return send(res, 200, off === 0 ? card(80618, 'Gunmaaster G9', 2026) + card(80615, 'The Middle of X', 2018, '1 week ago') : '');
    }
    if (p === '/category.php') {
      const c = u.searchParams.get('category');
      const page = +(u.searchParams.get('page') || 1);
      if (page > 1) return send(res, 200, '<html></html>');
      return send(res, 200, c === 'English' ? card(80615, 'The Middle of X', 2018) + card(70001, 'Big Daddy', 1999) : card(78915, 'Jailer 2', 2026));
    }
    if (p === '/tcategory.php') return send(res, 200, (+(u.searchParams.get('page') || 1)) > 1 ? '' : card(90001, 'Panchayat Season 4', 2025));
    if (p === '/view.php') return send(res, 200, `<html><title>X</title><a href="player.php?id=${u.searchParams.get('id')}">Play</a></html>`);
    if (p === '/player.php')
      return send(res, 200, `<video id="player"><track kind="captions" src="http://127.0.0.1:${vodPort}/movies/English%20Movies/2018/The%20Middle%20Of%20X%20(2018)/The%20Middle%20Of%20X%202018%20720p%20HDRip.mp4/index.vtt"></video>`);
    send(res, 404, 'nf');
  };
}

// ── FlixHub (Laravel) ────────────────────────────────────────────────────────
function flixServer(req, res) {
  const u = new URL(req.url, 'http://x');
  const fc = (type, slug, title) => `<a href="/watch/${type}/${slug}"><img src="https://image.tmdb.org/t/p/w500/${slug}.jpg" alt="${title}"></a>`;
  if (u.pathname === '/') return send(res, 200, `<html><head><title>FlixHub — Stream Movies & TV Series</title></head><body><a href="/movies?category=hollywood">Hollywood</a>${fc('movie', 'gunmaaster-g9', 'Gunmaaster G9')}${fc('series', 'reacher', 'Reacher')}</body></html>`);
  if (u.pathname === '/movies' || u.pathname === '/tv-shows') {
    if (+(u.searchParams.get('page') || 1) > 1) return send(res, 200, '<html></html>');
    return send(res, 200, u.pathname === '/movies' ? fc('movie', 'whalefall', 'Whalefall') : fc('series', 'visionquest', 'VisionQuest'));
  }
  if (u.pathname.startsWith('/watch/series/')) return send(res, 200, `<a href="/watch/series/reacher/s1e1">S01E01</a><source src="/stream/series/reacher/1/1">`);
  send(res, 404, 'nf');
}

// ── Softin FTP CMS (ICC) ─────────────────────────────────────────────────────
function softinServer(vodPort) {
  const S = 'abc123def456ghi789';
  return (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') {
      res.writeHead(302, { Location: `/dashboard.php?session=${S}` });
      return res.end();
    }
    if (u.searchParams.get('session') !== S) return send(res, 403, 'no session');
    if (u.pathname === '/dashboard.php') {
      const cat = u.searchParams.get('category');
      const page = +(u.searchParams.get('page') || 1);
      const c = (id, t) => `<a class="image" href="player.php?session=${S}&play=${id}"><img src="files/${id}.jpg" alt="${t}"></a>`;
      if (page > 1) return send(res, 200, '<html></html>');
      return send(
        res,
        200,
        `<html><title>ICC FTP SERVER</title><a href="?session=${S}&category=19">English Movies16495</a><a href="?session=${S}&category=36">Serials (English)2254</a><a href="?session=${S}&category=12">Adobe Collection77</a>` +
          (cat === '36' ? c(500, 'VisionQuest Season 01 (2026) (Hindi & English) Completed') : c(46449, 'Gunmaaster G9') + c(46455, 'Bride & Prejudice')),
      );
    }
    if (u.pathname === '/player.php') return send(res, 200, `<source src="http://127.0.0.1:${vodPort}/iccftps13/Movies/Hindi/Gunmaaster%20G9%20(2026)%201080p%20CAMRip.mp4">`);
    send(res, 404, 'nf');
  };
}

function sendVideo(req, res, file) {
  const size = statSync(file).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const start = m && m[1] ? +m[1] : 0;
  const end = m && m[2] ? +m[2] : size - 1;
  res.writeHead(m ? 206 : 200, {
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  });
  createReadStream(file, { start, end }).pipe(res);
}

function send(res, status, body, type = 'text/html; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(body);
}

function listen(handler, port) {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => handler(req, res, body));
    });
    s.listen(port, '127.0.0.1', () => resolve(s));
  });
}

export async function startMocks(base = 18080) {
  const ports = { h5ai: base, autoindex: base + 1, live: base + 2, cms: base + 3, flix: base + 4, softin: base + 5, portal: base + 6 };
  const servers = await Promise.all([
    listen(h5aiServer, ports.h5ai),
    listen(autoindexServer, ports.autoindex),
    listen(liveServer(ports.live), ports.live),
    listen(cmsServer(ports.cms), ports.cms),
    listen(flixServer, ports.flix),
    listen(softinServer(ports.softin), ports.softin),
    listen(
      (req, res) =>
        send(
          res,
          200,
          `<html><head><title>DhakaFlix</title></head><body>
<a href="http://127.0.0.1:${ports.h5ai}/DHAKA-FLIX-14/English%20Movies%20%281080p%29/">English Movies -1080p</a>
<a href="http://127.0.0.1:${ports.h5ai}/DHAKA-FLIX-14/KOREAN%20TV%20%26%20WEB%20Series/">KOREAN TV &amp; WEB Series</a>
<a href="https://www.youtube.com/@x">Islamic Content</a></body></html>`,
        ),
      ports.portal,
    ),
  ]);
  const urls = Object.fromEntries(Object.entries(ports).map(([k, p]) => [k, `http://127.0.0.1:${p}/`]));
  // a fake community directory (what the Cloudflare Worker returns)
  const dirPort = base + 7;
  const dirServers = [
    { id: 'demo1', url: urls.h5ai, kind: 'h5ai', name: 'DhakaFlix', roots: ['/DHAKA-FLIX-12/', '/DHAKA-FLIX-14/'], verified: true, reach: [] },
    { id: 'demo2', url: urls.live, kind: 'livetv', name: 'Live TV', verified: true, reach: [] },
    { id: 'demo3', url: urls.cms, kind: 'cms', name: 'CinePlex BD', verified: true, reach: [] },
    { id: 'demo4', url: 'http://10.255.255.1/', kind: 'h5ai', name: 'Khulna FTP (other ISP)', verified: true, reach: [] },
  ];
  servers.push(
    await listen((req, res) => {
      const p = new URL(req.url, 'http://x').pathname;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') return send(res, 204, '');
      if (p === '/v1/servers') return send(res, 200, JSON.stringify({ servers: dirServers }), 'application/json');
      if (p === '/v1/whoami') return send(res, 200, JSON.stringify({ asn: 24432, isp: 'Demo ISP (BDIX)' }), 'application/json');
      if (p === '/v1/trending') return send(res, 200, JSON.stringify({ items: [] }), 'application/json');
      if (p === '/v1/meta') return send(res, 200, 'null', 'application/json');
      // Cinemeta + OpenSubtitles look-alikes (tests point the app here with localStorage overrides)
      if (p.startsWith('/catalog/movie/top/search=')) {
        const q = decodeURIComponent(p.slice('/catalog/movie/top/search='.length, -5));
        return send(res, 200, JSON.stringify({ metas: [{ id: 'tt0816692', name: q.replace(/\b\w/g, (c) => c.toUpperCase()), releaseInfo: '2014', poster: `${urls.h5ai}poster.svg` }] }), 'application/json');
      }
      if (p === '/meta/movie/tt0816692.json')
        return send(res, 200, JSON.stringify({ meta: { id: 'tt0816692', name: 'Interstellar', releaseInfo: '2014', imdbRating: '8.7', description: 'A team of explorers travel through a wormhole in space.', genres: ['Adventure', 'Drama', 'Sci-Fi'], cast: ['Matthew McConaughey', 'Anne Hathaway'], director: ['Christopher Nolan'], runtime: '169 min', background: `http://127.0.0.1:${dirPort}/backdrop.svg` } }), 'application/json');
      if (p === '/subtitles/movie/tt0816692.json')
        return send(res, 200, JSON.stringify({ subtitles: [{ id: '1', lang: 'eng', url: `http://127.0.0.1:${dirPort}/sub/eng.srt` }, { id: '2', lang: 'ben', url: `http://127.0.0.1:${dirPort}/sub/ben.srt` }, { id: '3', lang: 'fre', url: `http://127.0.0.1:${dirPort}/sub/fre.srt` }] }), 'application/json');
      if (p === '/backdrop.svg') return send(res, 200, `<svg xmlns='http://www.w3.org/2000/svg' width='1920' height='1080'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#1e3a8a'/><stop offset='.5' stop-color='#7c3aed'/><stop offset='1' stop-color='#f59e0b'/></linearGradient></defs><rect width='1920' height='1080' fill='url(#g)'/><circle cx='1400' cy='420' r='260' fill='#fde68a' opacity='.8'/></svg>`, 'image/svg+xml');
      if (p.startsWith('/sub/')) return send(res, 200, '1\n00:00:01,000 --> 00:01:00,000\nOnline subtitle ' + p.slice(5, 8) + '\n', 'text/plain');
      send(res, 200, '{"ok":true}', 'application/json');
    }, dirPort),
  );
  urls.directory = `http://127.0.0.1:${dirPort}`;
  return { urls, close: () => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { urls } = await startMocks(+(process.env.MOCK_PORT || 18080));
  console.log('Mock BDIX servers running (add these in the app with dev mode on):');
  for (const [k, u] of Object.entries(urls)) console.log(`  ${k.padEnd(10)} ${u}`);
}
