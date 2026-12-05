import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS helper
import { startMocks } from '../../../scripts/mock-servers.mjs';
import { connectorFor, detectServer, expandDiscovered, fetchClient, netPolicy, toServerEntry, type Ctx, type RawItem, type ServerEntry } from '../src';

netPolicy.allowLoopback = true;
const ctx: Ctx = { http: fetchClient };
let mocks: { urls: Record<string, string>; close: () => Promise<void> };

beforeAll(async () => {
  mocks = await startMocks(18180);
});
afterAll(() => mocks.close());

async function scanAll(server: ServerEntry) {
  const out: RawItem[] = [];
  for await (const it of connectorFor(server.kind)!.scan(ctx, server, { concurrency: 2 })) out.push(it);
  return out;
}

describe('auto-detect + scan every server type', () => {
  it('h5ai (DhakaFlix): newest first, series detected, software skipped', async () => {
    const d = await detectServer(ctx, mocks.urls.h5ai + 'DHAKA-FLIX-14/');
    expect(d.kind).toBe('h5ai');
    const s = toServerEntry(d);
    const items = await scanAll(s);
    const titles = items.map((i) => i.title);
    expect(titles).toEqual(expect.arrayContaining(['Death of a Unicorn', 'Avatar: Fire and Ash', 'Dune Part Two', '18 Again']));
    expect(items.find((i) => i.title === '18 Again')!.type).toBe('series');
    expect(items.find((i) => i.title === 'Death of a Unicorn')!.categories).toContain('English');
    expect(titles.some((t) => /setup/i.test(t))).toBe(false);
    const movie = items.find((i) => i.title === 'Death of a Unicorn')!;
    expect(movie.posterCandidates?.[0]).toMatch(/a_AL_\.jpg$/);
    const r = await connectorFor('h5ai')!.resolve(ctx, s, movie);
    expect(r.files[0].url).toMatch(/\.mkv$/);
    expect(r.poster).toMatch(/a_AL_\.jpg$/);
    const series = await connectorFor('h5ai')!.resolve(ctx, s, items.find((i) => i.title === '18 Again')!);
    expect(series.episodes?.map((e) => [e.season, e.episode])).toEqual([[1, 1], [1, 2]]);
  });

  it('apache autoindex', async () => {
    const d = await detectServer(ctx, mocks.urls.autoindex);
    expect(d.kind).toBe('autoindex');
    const items = await scanAll(toServerEntry(d));
    expect(items.map((i) => i.title)).toEqual(expect.arrayContaining(['Blind Game', 'War']));
    expect(items.find((i) => i.title === 'Blind Game')!.addedAt).toBe(Date.UTC(2026, 10, 28, 21, 15));
    expect(items.find((i) => i.title === 'Blind Game')!.categories).toContain('Hindi');
  });

  it('LiveTV panel channels + fresh session url', async () => {
    const d = await detectServer(ctx, mocks.urls.live);
    expect(d.kind).toBe('livetv');
    const s = toServerEntry(d);
    const ch = await connectorFor('livetv')!.channels!(ctx, s);
    expect(ch).toHaveLength(2);
    expect(ch[0]).toMatchObject({ name: 'JAMUNA TV', category: 'Bangla' });
    expect(ch[0].logo).toMatch(/channel_logo\/JAMUNA\.TV\.png$/);
    const fresh = await connectorFor('livetv')!.freshChannelUrl!(ctx, s, ch[0]);
    expect(fresh).toMatch(/index\.m3u8\?session=/);
  });

  it('PHP CMS (CinePlex): latest, categories, nginx-vod → HLS', async () => {
    const d = await detectServer(ctx, mocks.urls.cms);
    expect(d.kind).toBe('cms');
    expect(d.discovered).toContain('http://172.16.50.4/');
    const s = toServerEntry(d);
    const items = await scanAll(s);
    expect(items[0].title).toBe('Gunmaaster G9');
    expect(items.map((i) => i.title)).toEqual(expect.arrayContaining(['The Middle of X', 'Big Daddy', 'Jailer 2', 'Panchayat']));
    expect(items.find((i) => i.title === 'Panchayat')!.type).toBe('series');
    const r = await connectorFor('cms')!.resolve(ctx, s, items.find((i) => i.title === 'The Middle of X')!);
    expect(r.files[0].url).toMatch(/\.mp4\/index\.m3u8$/);
    expect(r.files[0].format).toBe('hls');
  });

  it('FlixHub', async () => {
    const d = await detectServer(ctx, mocks.urls.flix);
    expect(d.kind).toBe('flixhub');
    const s = toServerEntry(d);
    const items = await scanAll(s);
    expect(items.map((i) => i.title)).toEqual(expect.arrayContaining(['Gunmaaster G9', 'Whalefall', 'Reacher', 'VisionQuest']));
    const r = await connectorFor('flixhub')!.resolve(ctx, s, items.find((i) => i.title === 'Whalefall')!);
    expect(r.files[0].url).toMatch(/\/stream\/movie\/whalefall$/);
  });

  it('Softin (ICC): session picked up from redirect, never in the shared url', async () => {
    const d = await detectServer(ctx, mocks.urls.softin);
    expect(d.kind).toBe('softin');
    expect(d.secret?.session).toBe('abc123def456ghi789');
    expect(d.url).not.toMatch(/session/);
    const s = toServerEntry(d);
    const items = await scanAll(s);
    expect(items.map((i) => i.title)).toEqual(expect.arrayContaining(['Gunmaaster G9', 'Bride & Prejudice', 'VisionQuest']));
    expect(items.find((i) => i.title === 'VisionQuest')!.type).toBe('series');
    const r = await connectorFor('softin')!.resolve(ctx, s, items.find((i) => i.title === 'Gunmaaster G9')!);
    expect(r.files[0].url).toMatch(/Gunmaaster%20G9.*\.mp4$/);
  });

  it('portal discovers partner servers with their roots', async () => {
    const d = await detectServer(ctx, mocks.urls.portal);
    expect(d.kind).toBe('portal');
    expect(d.discovered.some((u) => /youtube/.test(u))).toBe(false);
    const found = await expandDiscovered(ctx, d.discovered);
    expect(found).toHaveLength(1);
    expect(found[0].kind).toBe('h5ai');
    expect(found[0].roots).toEqual(['/DHAKA-FLIX-14/English Movies (1080p)/', '/DHAKA-FLIX-14/KOREAN TV & WEB Series/']);
    const items = await scanAll(toServerEntry(found[0]));
    expect(items.length).toBe(4);
  });
});
