import { describe, expect, it } from 'vitest';
import { categorize, isGroupingFolder, isJunkFolder, looksLikeSeriesContainer, parseName, titleKey } from '../src/parse';
import { banglaToLatin, search } from '../src/search';
import { buildCatalog, buildRows, byRow } from '../src/catalog';
import { isAllowedServerUrl, stripSecrets, extractSession, isForbiddenHost } from '../src/net';
import { parseCards, relativeTime } from '../src/connectors/cms';
import { parseAutoindex } from '../src/connectors/autoindex';
import { childrenOf } from '../src/connectors/h5ai';
import { parseM3U } from '../src/connectors/live';
import type { RawItem } from '../src/types';

describe('parseName (real BDIX names)', () => {
  it('movie file with lots of noise', () => {
    const p = parseName('Death of a Unicorn (2025) 1080p BluRay x265 HEVC ESub [Dual Audio][Hindi 5.1+English 5.1] -HDHub.mkv');
    expect(p.title).toBe('Death of a Unicorn');
    expect(p.year).toBe(2025);
    expect(p.quality).toBe('1080p');
    expect(p.tags).toEqual(expect.arrayContaining(['Dual Audio', 'HEVC', 'Hindi', 'English']));
    expect(p.isSeries).toBe(false);
  });
  it('dotted scene name', () => {
    const p = parseName('Dune.Part.Two.2024.1080p.BluRay.x264.mkv');
    expect(p.title).toBe('Dune Part Two');
    expect(p.year).toBe(2024);
  });
  it('series folder', () => {
    const p = parseName('18 Again (TV Series 2020) 720p [Dual Audio]/');
    expect(p.title).toBe('18 Again');
    expect(p.year).toBe(2020);
    expect(p.isSeries).toBe(true);
  });
  it('episode file', () => {
    const p = parseName('18 Again S01E02  720p AMZN WEBRip x265 HEVC ESub [Dual Audio][Hindi 2.0+Korean 2.0] -MsMod.mkv');
    expect(p).toMatchObject({ title: '18 Again', season: 1, episode: 2, isSeries: true });
  });
  it('hyphen subtitle', () => {
    expect(parseName('Avatar-Fire and Ash (2025) 1080p [Dual Audio]').title).toBe('Avatar: Fire and Ash');
  });
  it('ongoing series year range', () => {
    const p = parseName('A Bloody Lucky Day (TV Series 2023– ) 720p [Dual Audio]');
    expect(p.title).toBe('A Bloody Lucky Day');
    expect(p.year).toBe(2023);
  });
  it('cam rip tagged', () => {
    expect(parseName('Gunmaaster G9 (2026) 1080p CAMRip.mp4').tags).toContain('CAM');
  });
  it('grouping folders (including year-tagged BDIX category folders)', () => {
    for (const n of [
      '(2025) 1080p',
      '2026',
      '(1995) 1080p & Before',
      'Season 1',
      'A',
      'English Movies (2016)',
      'English Movies (2014 & Old)',
      'Hindi Web Series (2025)',
      'Korean TV & Web Series (2023-2025)',
      '4K Movies Collection',
      'IMDb Top 250 Movies',
      'TV SERIES [PART-2]',
    ]) {
      expect(isGroupingFolder(n), n).toBe(true);
    }
    for (const title of [
      'Jailer 2 (2026)',
      'Scary Movie (2000)',
      'The Lego Movie (2014)',
      '18 Again (TV Series 2020) 720p [Dual Audio]',
      '11.22.63 (TV Mini-Series 2016)',
    ]) {
      expect(isGroupingFolder(title), title).toBe(false);
    }
    expect(parseName('11.22.63 (TV Mini-Series 2016)').title).toBe('11 22 63');
    expect(parseName('11.22.63 (TV Mini-Series 2016)').year).toBe(2016);
    expect(looksLikeSeriesContainer('disk5 / MOVIE SERIES')).toBe(false);
    expect(looksLikeSeriesContainer('disk5 / TV SERIES [PART-3]')).toBe(true);
    expect(isJunkFolder('GAMES [PART TWO]')).toBe(true);
    expect(isJunkFolder('Squid Game (TV Series 2021)')).toBe(false);
    expect(isJunkFolder('Blind Game (2026)')).toBe(false);
  });
  it('categories from DhakaFlix paths', () => {
    expect(categorize('DHAKA-FLIX-7 / Kolkata Bangla Movies')).toContain('Bangla');
    expect(categorize('SOUTH INDIAN MOVIES / Hindi Dubbed')).toEqual(expect.arrayContaining(['South Indian', 'Hindi', 'Dual Audio']));
    expect(categorize('Anime & Cartoon TV Series')).toEqual(expect.arrayContaining(['Anime', 'Animation']));
  });
});

describe('security helpers', () => {
  it('strips personal sessions before sharing', () => {
    expect(stripSecrets('http://10.16.100.244/dashboard.php?session=3b4e766aee&category=19')).toBe('http://10.16.100.244/dashboard.php?category=19');
    expect(extractSession('http://10.16.100.244/dashboard.php?session=3b4e766aeeca5891')).toBe('3b4e766aeeca5891');
  });
  it('blocks dangerous hosts', () => {
    for (const h of ['localhost', '127.0.0.1', '169.254.169.254', '0.0.0.0', '::1', 'metadata.google.internal']) expect(isForbiddenHost(h)).toBe(true);
    expect(isAllowedServerUrl('http://172.16.50.4/')).toBe(true);
    expect(isAllowedServerUrl('http://cineplexbd.net/')).toBe(true);
    expect(isAllowedServerUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedServerUrl('http://user:pw@10.0.0.1/')).toBe(false);
    expect(isAllowedServerUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
  });
});

describe('listing parsers', () => {
  it('h5ai children only', () => {
    const items = [
      { href: '/', time: 1 },
      { href: '/DHAKA-FLIX-14/', time: 1 },
      { href: '/DHAKA-FLIX-14/English%20Movies%20%281080p%29/', time: 2 },
      { href: '/DHAKA-FLIX-14/English%20Movies%20%281080p%29/%282025%29%201080p/', time: 3, size: null },
      { href: '/DHAKA-FLIX-14/English%20Movies%20%281080p%29/%282025%29%201080p/deep/', time: 3 },
    ];
    const c = childrenOf(items, '/DHAKA-FLIX-14/English%20Movies%20%281080p%29/', 'http://172.16.50.14');
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ name: '(2025) 1080p', isDir: true, mtime: 3 });
  });
  it('apache autoindex with dates and sizes', () => {
    const html = `<pre><a href="?C=N;O=D">Name</a>\n<a href="../">Parent Directory</a>\n<a href="Blind%20Game%20(2026)/">Blind Game (2026)/</a>   28-Nov-2026 21:15    -\n<a href="x.mkv">x.mkv</a>   2026-11-28 21:15  2.1G\n</pre>`;
    const e = parseAutoindex(html, 'http://cdn1.example.net/Movies/Hindi/2026/');
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ name: 'Blind Game (2026)', isDir: true });
    expect(e[0].mtime).toBe(Date.UTC(2026, 10, 28, 21, 15));
    expect(e[1].size).toBeGreaterThan(2e9);
  });
  it('cms cards (CinePlex markup)', () => {
    const html = `<a href="view.php?id=80591&h=" class="group"><img src="/uploads/1796.jpg" alt="Big Daddy" class="poster-aspect"><div>8.0</div> 1999 2 days ago 401 Hits</a>`;
    const cards = parseCards(html, 'http://cineplexbd.net/', Date.UTC(2026, 11, 1));
    expect(cards[0]).toMatchObject({ ref: 'http://cineplexbd.net/view.php?id=80591', title: 'Big Daddy', year: 1999, hits: 401, poster: 'http://cineplexbd.net/uploads/1796.jpg' });
    expect(cards[0].addedAt).toBe(Date.UTC(2026, 11, 1) - 2 * 864e5);
    expect(relativeTime('3 weeks ago', 0)).toBe(-3 * 6048e5);
  });
  it('m3u playlist', () => {
    const ch = parseM3U('#EXTM3U\n#EXTINF:-1 tvg-id="ntv" tvg-logo="http://x/ntv.png" group-title="Bangla",NTV HD\nhttp://10.0.0.5/ntv/index.m3u8\n', 'http://10.0.0.5/', 's');
    expect(ch[0]).toMatchObject({ id: 'ntv', name: 'NTV HD', category: 'Bangla', url: 'http://10.0.0.5/ntv/index.m3u8' });
  });
});

describe('catalog + search', () => {
  const item = (serverId: string, title: string, year: number, extra: Partial<RawItem> = {}): RawItem => ({ serverId, ref: serverId + title, title, year, type: 'movie', categories: ['Hindi'], ...extra });
  const items = [
    item('a', 'Jailer 2', 2026, { addedAt: 3, quality: '720p' }),
    item('b', 'Jailer 2', 2026, { addedAt: 5, quality: '1080p', poster: 'p.jpg' }),
    item('a', 'Avengers: Endgame', 2019, { addedAt: 1, categories: ['English'] }),
    item('c', 'Dhurandhar The Revenge', 2026, { addedAt: 4 }),
    item('c', 'Pathaan', 2023, { addedAt: 2 }),
  ];
  const cat = buildCatalog(items);
  it('merges the same title across servers', () => {
    const j = cat.find((t) => t.title === 'Jailer 2')!;
    expect(j.sources).toHaveLength(2);
    expect(j.quality).toBe('1080p');
    expect(j.addedAt).toBe(5);
    expect(titleKey('The Jailer 2', 2026, 'movie')).toBe(titleKey('jailer-2', 2026, 'movie'));
  });
  it('rows newest first', () => {
    const rows = buildRows(cat);
    const newRow = rows.find((r) => r.id === 'new')!;
    expect(newRow.items[0].title).toBe('Jailer 2');
    expect(rows.find((r) => r.id === 'hindi')!.items.map((t) => t.title)).toEqual(['Jailer 2', 'Dhurandhar The Revenge', 'Pathaan']);
  });
  it('continue-watching row shows even with one title', () => {
    const rows = buildRows(cat, { continueKeys: [cat.find((t) => t.title === 'Pathaan')!.key] });
    expect(rows[0]).toMatchObject({ id: 'continue' });
    expect(rows[0].items.map((t) => t.title)).toEqual(['Pathaan']);
  });
  it('trending matches titleKey without tmdbId and byRow serves full row lists', () => {
    const extra = [
      item('a', 'Inception', 2010, { addedAt: 10, categories: ['English', 'Thriller'], tags: ['Dual Audio'], quality: '2160p' }),
      item('a', 'Interstellar', 2014, { addedAt: 9, categories: ['English', '4K'], tags: ['Dual Audio'], quality: '2160p' }),
      item('a', 'The Dark Knight', 2008, { addedAt: 8, categories: ['English', 'Thriller'], tags: ['Dual Audio'], quality: '2160p' }),
      item('s', 'Breaking Bad', 2008, { addedAt: 11, type: 'series', categories: ['English', 'Thriller'] }),
    ];
    const bigCat = buildCatalog([...items, ...extra]);
    const rows = buildRows(bigCat, {
      perRow: 2,
      trending: new Set([titleKey('Inception', 2010, 'movie'), titleKey('Interstellar', 2014, 'movie'), titleKey('Dark Knight', 2008, 'movie')]),
    });
    expect(rows.find((r) => r.id === 'trending')?.items.map((t) => t.title)).toEqual(['Inception', 'Interstellar']);
    expect(byRow(bigCat, '4k')).toHaveLength(3);
    expect(byRow(bigCat, 'dual')).toHaveLength(3);
    expect(byRow(bigCat, 'thriller')).toHaveLength(3);
    expect(byRow(bigCat, 'new-series').map((t) => t.title)).toEqual(['Breaking Bad']);

    // falls back to popular hits when Cinemeta trending has < 3 matches
    const hitCat = buildCatalog([
      item('a', 'Hit A', 2025, { hits: 50 }),
      item('a', 'Hit B', 2025, { hits: 120 }),
      item('a', 'Hit C', 2025, { hits: 80 }),
    ]);
    const fallbackRows = buildRows(hitCat, { trending: new Set(['tmdb:999999']) });
    expect(fallbackRows.find((r) => r.id === 'trending')?.items.map((t) => t.title)).toEqual(['Hit B', 'Hit C', 'Hit A']);
  });
  it('search: typos, Bangla speech, years', () => {
    expect(search(cat, 'avngers endgam')[0].title).toBe('Avengers: Endgame');
    expect(banglaToLatin('জেইলার')).toBe('jeilar');
    expect(search(cat, 'জেইলার')[0].title).toBe('Jailer 2');
    expect(search(cat, 'পাঠান')[0].title).toBe('Pathaan');
    expect(search(cat, 'dhurandhar')[0].title).toBe('Dhurandhar The Revenge');
    // Hindi voice search (Devanagari)
    expect(search(cat, 'जेलर 2')[0].title).toBe('Jailer 2');
    expect(search(cat, 'पठान')[0].title).toBe('Pathaan');
    expect(search(cat, 'धुरंधर')[0].title).toBe('Dhurandhar The Revenge');
  });
});

import { mediaUrls } from '../src/html';
describe('relative media sources (CinePlex 2026 layout)', () => {
  it('resolves <source src="/hls/.../master.m3u8"> against the page', () => {
    const html = `<video id="player"><source src="/hls/tr3/Pakistani%20Series/Meray%20Mohsin%20%282019%29/Season%201/Meray%20Mohsin-EP%2002.mp4/master.m3u8" type="application/x-mpegURL"/></video><img src="\${poster}">`;
    expect(mediaUrls(html, 'http://cineplexbd.net/watch.php?id=35515&season=1&ep=2')).toEqual([
      'http://cineplexbd.net/hls/tr3/Pakistani%20Series/Meray%20Mohsin%20%282019%29/Season%201/Meray%20Mohsin-EP%2002.mp4/master.m3u8',
    ]);
  });
});

import { attachSubs, walkDirectory } from '../src/connectors/dirwalk';
describe('subtitles next to videos', () => {
  it('matches .srt files to their video and names the language', () => {
    const files = [
      { url: 'http://x/Movie.2024.1080p.mkv', name: 'Movie.2024.1080p.mkv' },
      { url: 'http://x/Movie.2024.720p.mkv', name: 'Movie.2024.720p.mkv' },
    ];
    attachSubs(files, [
      { name: 'Movie.2024.1080p.eng.srt', url: 'http://x/Movie.2024.1080p.eng.srt', isDir: false },
      { name: 'Movie.2024.1080p.bangla.srt', url: 'http://x/Movie.2024.1080p.bangla.srt', isDir: false },
      { name: 'poster.jpg', url: 'http://x/poster.jpg', isDir: false },
    ] as never);
    expect(files[0]).toMatchObject({ subs: [{ label: 'English' }, { label: 'বাংলা' }] });
    expect((files[1] as { subs?: unknown }).subs).toBeUndefined();
  });
  it('gives a lone video every subtitle in the folder', () => {
    const files = [{ url: 'http://x/a.mkv', name: 'a.mkv' }];
    attachSubs(files, [{ name: 'English.srt', url: 'http://x/English.srt', isDir: false }] as never);
    expect(files[0]).toMatchObject({ subs: [{ url: 'http://x/English.srt' }] });
  });

  it('never starves TV Series when maxItems is capped on Android TV LITE scans', async () => {
    const tree: Record<string, { name: string; url: string; isDir: boolean }[]> = {
      'http://x/': [
        { name: 'disk1', url: 'http://x/disk1/', isDir: true },
        { name: 'disk9', url: 'http://x/disk9/', isDir: true },
      ],
      'http://x/disk1/': [{ name: 'English Movies (2025)', url: 'http://x/disk1/movies/', isDir: true }],
      'http://x/disk9/': [{ name: 'TV SERIES [PART-2]', url: 'http://x/disk9/series/', isDir: true }],
      'http://x/disk1/movies/': Array.from({ length: 40 }, (_, i) => ({
        name: `Blockbuster ${i + 1} (2025)`,
        url: `http://x/disk1/movies/m${i + 1}/`,
        isDir: true,
      })),
      'http://x/disk9/series/': Array.from({ length: 15 }, (_, i) => ({
        name: `Hit Show ${i + 1} (TV Series 2025)`,
        url: `http://x/disk9/series/s${i + 1}/`,
        isDir: true,
      })),
    };
    const out: RawItem[] = [];
    for await (const it of walkDirectory(
      { http: async () => ({ status: 200, url: '', headers: {}, text: '' }) },
      { id: 'x', name: 'Mock', url: 'http://x/', kind: 'autoindex', source: 'user' },
      async (_c, u) => tree[u] ?? [],
      { maxItems: 20, concurrency: 2 },
    )) {
      out.push(it);
    }
    expect(out).toHaveLength(20);
    expect(out.filter((x) => x.type === 'series').length).toBeGreaterThanOrEqual(8);
    expect(out.filter((x) => x.type === 'movie').length).toBeGreaterThanOrEqual(5);
  });
});
