import { isPrivateIPv4, type Channel } from '@janala/core';
import { ExternalLink, Maximize2, Play, Radio, RefreshCw, Search, SkipForward, VolumeX, X } from 'lucide-react';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Chip, Empty, F, FocusWrap, Zone } from '../components/ui';
import { Video } from '../components/Video';
import { directoryBase } from '../lib/directory';
import { freshChannelUrl, syncAdminNow } from '../lib/engine';
import { t, useLang } from '../lib/i18n';
import { openExternal, playNative } from '../lib/native';
import { isAndroid, isTV, platform } from '../lib/platform';
import { settings } from '../lib/settings';
import { toast, useStore } from '../lib/store';

const ChannelLogo = memo(function ChannelLogo({ c }: { c: Channel }) {
  const [bad, setBad] = useState(false);
  if (!c.logo || bad)
    return <span className="px-2 text-center text-sm font-black leading-tight text-black/75">{c.name.replace(/\b(HD|TV)\b/g, '').trim().slice(0, 14)}</span>;
  return <img src={c.logo} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} className="max-h-[80%] max-w-[85%] object-contain" />;
});

const ChannelGridCard = memo(function ChannelGridCard({ c, active, onSelect }: { c: Channel; active: boolean; onSelect: (ch: Channel) => void }) {
  return (
    <F
      onPress={() => onSelect(c)}
      className={`group flex flex-col items-center gap-2 rounded-2xl p-3 transition-transform duration-150 hover:-translate-y-0.5 ${
        active ? 'bg-white/15 ring-2 ring-brand' : 'bg-white/5 hover:bg-white/10'
      } [&.is-focused]:scale-105 [&.is-focused]:bg-white [&.is-focused]:text-black`}
    >
      <div className="grid aspect-video w-full place-items-center overflow-hidden rounded-xl bg-white">
        <ChannelLogo c={c} />
      </div>
      <span className="line-clamp-1 text-center text-xs font-semibold">{c.name}</span>
    </F>
  );
});

const CH_PAGE = 84;

const keyOf = (c: Channel) => c.name.toLowerCase().replace(/[^a-z0-9ঀ-৿]/g, '') || `${c.serverId}|${c.id}`;

function isPublicStream(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !isPrivateIPv4(u.hostname) && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1';
  } catch {
    return false;
  }
}

function buildProxyStreamUrl(rawUrl: string, ua?: string): string {
  const uaParam = ua ? `&ua=${encodeURIComponent(ua)}` : '';
  return `${directoryBase()}/v1/hls-proxy?url=${encodeURIComponent(rawUrl)}${uaParam}`;
}

export function Live() {
  useLang();
  const nav = useNavigate();
  const all = useStore((s) => s.channels);
  const servers = useStore((s) => s.servers);
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [visibleCount, setVisibleCount] = useState(CH_PAGE);
  const moreRef = useRef<HTMLDivElement>(null);
  const [cat, setCatRaw] = useState(() => {
    try {
      return localStorage.getItem('janala:live-cat') || 'all';
    } catch {
      return 'all';
    }
  });
  const setCat = (c: string) => {
    setCatRaw(c);
    try {
      localStorage.setItem('janala:live-cat', c);
    } catch {
      /* no storage */
    }
  };

  const [cur, setCur] = useState<Channel | null>(null);
  const [play, setPlay] = useState<{ src: string; n: number } | null>(null);
  const [down, setDown] = useState(false);
  const [muted, setMuted] = useState(false);
  const [banner, setBanner] = useState(false);
  const bannerTimer = useRef<number>();
  const attempt = useRef({ key: '', alt: 0, proxied: false, again: false, n: 0 });
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);

  // Immediately sync Admin Panel M3U playlists upon opening Live TV
  useEffect(() => {
    void syncAdminNow();
  }, []);

  const manualSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await syncAdminNow(true);
      toast('✓ লাইভ চ্যানেল আপডেট হয়েছে');
    } finally {
      setSyncing(false);
    }
  };

  const rank = useMemo(() => {
    const m = new Map<string, number>();
    servers
      .filter((s) => s.enabled !== false && s.reachable !== false)
      .sort((a, b) => Number(!!b.admin) - Number(!!a.admin) || (a.latencyMs ?? 9e9) - (b.latencyMs ?? 9e9))
      .forEach((s, i) => m.set(s.id, i));
    return m;
  }, [servers]);
  const serverName = (id: string) => servers.find((s) => s.id === id)?.name;

  const groups = useMemo(() => {
    const g = new Map<string, Channel[]>();
    for (const c of all) {
      if (!rank.has(c.serverId)) continue;
      const k = keyOf(c);
      const list = g.get(k);
      if (list) list.push(c);
      else g.set(k, [c]);
    }
    for (const list of g.values()) list.sort((a, b) => rank.get(a.serverId)! - rank.get(b.serverId)!);
    return g;
  }, [all, rank]);

  const channels = useMemo(() => [...groups.values()].map((l) => l[0]), [groups]);
  const cats = useMemo(() => ['all', ...new Set(channels.map((c) => c.category).filter(Boolean) as string[])], [channels]);

  // Reset stored category if that category no longer exists after playlist sync
  useEffect(() => {
    if (cat !== 'all' && !cats.includes(cat)) setCat('all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cats]);

  const list = useMemo(() => {
    const byCat = cat === 'all' ? channels : channels.filter((c) => c.category === cat);
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return byCat;
    return byCat.filter((c) => c.name.toLowerCase().includes(q) || (c.category ?? '').toLowerCase().includes(q));
  }, [channels, cat, deferredQuery]);

  // Reset windowed render slice on filter/search change and progressively expand via IntersectionObserver
  useEffect(() => {
    setVisibleCount(CH_PAGE);
  }, [cat, deferredQuery]);

  useEffect(() => {
    const el = moreRef.current;
    if (!el || visibleCount >= list.length || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((v) => Math.min(list.length, v + CH_PAGE));
        }
      },
      { rootMargin: '480px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visibleCount, list.length]);

  const requestedKey = useRef<string | null>((() => {
    try {
      return localStorage.getItem('janala:live-last');
    } catch {
      return null;
    }
  })());

  const tune = async (c: Channel, alt = 0, proxied = false, again = false, fromUser = false) => {
    const key = keyOf(c);
    if (fromUser) requestedKey.current = null;
    const pick = groups.get(key)?.[alt] ?? c;
    const n = attempt.current.n + 1;
    attempt.current = { key, alt, proxied, again, n };
    setDown(false);
    setMuted(false);
    setCur(pick);
    setBanner(true);
    clearTimeout(bannerTimer.current);
    bannerTimer.current = window.setTimeout(() => setBanner(false), 4000);
    try {
      localStorage.setItem('janala:live-last', keyOf(pick));
    } catch {
      /* no storage */
    }
    const rawSrc = await freshChannelUrl(pick);
    if (attempt.current.n !== n) return;

    // On HTTPS Web, plain http:// public streams are blocked as Mixed Content unless proxied;
    // also if direct HLS failed (CORS or User-Agent required), retry via /v1/hls-proxy!
    const forceHttpsProxy = platform() === 'web' && window.location.protocol === 'https:' && rawSrc.startsWith('http://') && isPublicStream(rawSrc);
    const useProxy = (proxied || forceHttpsProxy || !!pick.ua) && isPublicStream(rawSrc);
    const src = useProxy ? buildProxyStreamUrl(rawSrc, pick.ua) : rawSrc;
    setPlay({ src, n });
  };

  // Fallback sequence: 1) proxy fallback for CORS/UA streams → 2) fresh session retry → 3) alternate server → 4) Off Air
  const onStreamError = () => {
    const a = attempt.current;
    if (!cur || keyOf(cur) !== a.key) return;
    if (!a.proxied && isPublicStream(cur.url)) return void tune(cur, a.alt, true, a.again);
    if (!a.again) return void tune(cur, a.alt, a.proxied, true);
    if ((groups.get(a.key)?.length ?? 0) > a.alt + 1) return void tune(cur, a.alt + 1, false, false);
    setDown(true);
  };

  const playNextChannel = () => {
    if (!list.length) return;
    const i = cur ? list.findIndex((x) => keyOf(x) === keyOf(cur)) : -1;
    tune(list[(i + 1) % list.length], 0, false, false, true);
  };

  const openInVlc = async () => {
    if (!cur) return;
    const rawSrc = await freshChannelUrl(cur);
    if (isAndroid()) {
      const r = await playNative({ url: rawSrc, title: cur.name, engine: settings.get().playerEngine });
      if (r) return;
    }
    await openExternal(rawSrc, cur.name);
  };

  useEffect(() => {
    if (!list[0]) return;
    if (requestedKey.current) {
      const target = list.find((c) => keyOf(c) === requestedKey.current);
      if (target) {
        requestedKey.current = null;
        if (!cur || keyOf(cur) !== keyOf(target)) void tune(target);
        return;
      }
    }
    if (!cur) void tune(list[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!cur || !list.length) return;
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'INPUT') return;
      const i = list.findIndex((c) => keyOf(c) === keyOf(cur));
      if (e.keyCode === 427 || e.key === 'ChannelUp' || e.key === 'PageUp') tune(list[(i + 1) % list.length]);
      else if (e.keyCode === 428 || e.key === 'ChannelDown' || e.key === 'PageDown') tune(list[(i - 1 + list.length) % list.length]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const tv = isTV();
  const [ui, setUi] = useState(true);
  const uiRef = useRef(true);
  uiRef.current = ui;
  const hideTimer = useRef<number>();
  const showUi = () => {
    setUi(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setUi(false), 7000);
  };
  useEffect(() => {
    if (!tv) return;
    showUi();
    const onKey = (e: KeyboardEvent) => {
      const back = e.keyCode === 10009 || e.keyCode === 461 || e.key === 'Escape' || e.key === 'Backspace';
      const left = e.key === 'ArrowLeft' || e.keyCode === 37;
      const right = e.key === 'ArrowRight' || e.keyCode === 39;
      if (!uiRef.current) {
        if (back) return;
        e.preventDefault();
        e.stopPropagation();
        if (left || right) {
          const l = listRef.current;
          const c = curRef.current;
          if (!l.length || !c) return;
          const i = l.findIndex((x) => keyOf(x) === keyOf(c));
          tuneRef.current(l[(i + (right ? 1 : -1) + l.length) % l.length]);
        }
        showUi();
        return;
      }
      if (back) {
        e.preventDefault();
        e.stopPropagation();
        clearTimeout(hideTimer.current);
        setUi(false);
        return;
      }
      showUi();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      clearTimeout(hideTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tv]);
  const tuneRef = useRef(tune);
  tuneRef.current = tune;
  const listRef = useRef(list);
  listRef.current = list;
  const curRef = useRef(cur);
  curRef.current = cur;

  useEffect(() => {
    if (tv && ui && cur) setTimeout(() => setFocus('CH:' + keyOf(cur)), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui]);

  if (!channels.length)
    return (
      <Empty
        icon={<Radio className="h-8 w-8" />}
        title={t('emptyTitle')}
        sub={t('emptySub')}
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <Button autoFocus icon={<RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />} onPress={manualSync}>
              চ্যানেল সিঙ্ক করুন
            </Button>
            <Button variant="glass" onPress={() => nav('/servers')}>
              {t('addServer')}
            </Button>
          </div>
        }
      />
    );

  if (tv)
    return (
      <div className="fixed inset-0 z-50 bg-black">
        {play && !down && (
          <Video key={play.n} ref={video} src={play.src} hls stallMs={8500} className="h-full w-full object-contain" onError={onStreamError} onMuted={() => setMuted(true)} onPlaying={() => setMuted(!!video.current?.muted)} />
        )}
        {down && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-xl text-white/80">
            <div className="space-y-4">
              <Radio className="mx-auto h-12 w-12 opacity-60" />
              <p>{t('offAir')}</p>
              <Zone className="flex flex-wrap justify-center gap-3">
                {isAndroid() && (
                  <Button icon={<Play className="h-5 w-5" />} onPress={openInVlc}>
                    ZUBRO VLC প্লেয়ারে চালান
                  </Button>
                )}
                <Button variant="glass" icon={<SkipForward className="h-5 w-5" />} onPress={playNextChannel}>
                  পরবর্তী চ্যানেল
                </Button>
              </Zone>
            </div>
          </div>
        )}
        {!ui && banner && cur && (
          <div key={keyOf(cur)} className="absolute left-10 top-8 flex items-center gap-4 rounded-2xl bg-black/75 px-5 py-3">
            <div className="flex h-14 w-24 items-center justify-center overflow-hidden rounded-xl bg-white">
              <ChannelLogo c={cur} />
            </div>
            <span className="text-2xl font-bold">{cur.name}</span>
          </div>
        )}
        <Zone trap className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-10 pb-8 pt-20 ${ui ? '' : 'hidden'}`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {cur && (
              <div className="flex items-center gap-3 text-lg font-semibold">
                <span className="h-2.5 w-2.5 rounded-full bg-brand" /> LIVE · {cur.name}
                {serverName(cur.serverId) && <span className="text-base font-normal text-white/50">· {serverName(cur.serverId)}</span>}
              </div>
            )}
            <div className="flex items-center gap-2">
              {isAndroid() && cur && (
                <Button variant="glass" icon={<Play className="h-4 w-4" />} onPress={openInVlc} className="text-sm">
                  VLC প্লেয়ার
                </Button>
              )}
              <Button variant="glass" icon={<RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />} onPress={manualSync} className="text-sm">
                সিঙ্ক
              </Button>
            </div>
          </div>
          <Zone className="no-scrollbar flex gap-2 overflow-x-auto py-1">
            {cats.map((c) => (
              <Chip key={c} active={c === cat} big onPress={() => setCat(c)}>
                {c === 'all' ? `${t('allChannels')} (${channels.length})` : c}
              </Chip>
            ))}
          </Zone>
          <Zone>
            <div
              className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto py-2"
              onFocusCapture={() => {
                if (visibleCount < list.length) setVisibleCount((v) => Math.min(list.length, v + CH_PAGE));
              }}
            >
              {list.slice(0, visibleCount).map((c) => (
                <F
                  key={c.serverId + c.id}
                  focusKey={'CH:' + keyOf(c)}
                  onPress={() => (tune(c, 0, false, false, true), showUi())}
                  className={`flex w-32 shrink-0 flex-col items-center gap-1 rounded-xl p-1.5 ${cur && keyOf(cur) === keyOf(c) ? 'bg-brand/80' : 'bg-black/40'} [&.is-focused]:bg-white [&.is-focused]:text-black`}
                >
                  <div className="flex h-16 w-full items-center justify-center overflow-hidden rounded-lg bg-white">
                    <ChannelLogo c={c} />
                  </div>
                  <span className="w-full truncate text-center text-sm font-bold">{c.name}</span>
                </F>
              ))}
            </div>
          </Zone>
          <p className="mt-3 text-sm text-white/50">← → {t('liveHintTv')}</p>
        </Zone>
        {muted && !down && (
          <Button
            variant="glass"
            icon={<VolumeX className="h-5 w-5" />}
            onPress={() => {
              if (video.current) video.current.muted = false;
              setMuted(false);
            }}
            className="absolute right-10 top-8"
          >
            {t('tapSound')}
          </Button>
        )}
      </div>
    );

  return (
    <div className="px-4 pb-10 pt-5 md:px-12 md:pt-8">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/10">
          {play && !down && (
            <Video key={play.n} ref={video} src={play.src} hls stallMs={8500} className="h-full w-full object-contain" onError={onStreamError} onMuted={() => setMuted(true)} onPlaying={() => setMuted(!!video.current?.muted)} />
          )}
          {down && (
            <div className="absolute inset-0 grid place-items-center p-6 text-center text-white/80">
              <div className="space-y-3">
                <Radio className="mx-auto h-10 w-10 opacity-60" />
                <p>{t('offAir')}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {isAndroid() ? (
                    <Button icon={<Play className="h-4 w-4" />} onPress={openInVlc} className="text-sm">
                      ZUBRO VLC প্লেয়ারে চালান
                    </Button>
                  ) : (
                    <Button variant="glass" icon={<ExternalLink className="h-4 w-4" />} onPress={openInVlc} className="text-sm">
                      বাইরের প্লেয়ারে খুলুন
                    </Button>
                  )}
                  <Button variant="glass" icon={<SkipForward className="h-4 w-4" />} onPress={playNextChannel} className="text-sm">
                    পরবর্তী চ্যানেল
                  </Button>
                </div>
              </div>
            </div>
          )}
          {muted && !down && (
            <Button
              variant="glass"
              icon={<VolumeX className="h-5 w-5" />}
              onPress={() => {
                if (video.current) video.current.muted = false;
                setMuted(false);
              }}
              className="absolute bottom-3 left-3"
            >
              {t('tapSound')}
            </Button>
          )}
          {cur && (
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/65 px-3 py-1.5 text-sm font-semibold backdrop-blur">
              <span className="h-2 w-2 animate-pulse rounded-full bg-brand" /> LIVE · {cur.name}
              {serverName(cur.serverId) && <span className="font-normal text-white/55">· {serverName(cur.serverId)}</span>}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-end gap-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-3xl font-black md:text-4xl">{t('live')}</h1>
            <Button variant="glass" icon={<RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />} onPress={manualSync} className="text-sm">
              সিঙ্ক
            </Button>
          </div>
          <p className="text-white/55">
            {list.length} / {channels.length} চ্যানেল চালু · CH+ / CH− দিয়ে বদলান
          </p>

          <FocusWrap className="relative rounded-2xl">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="চ্যানেল খুঁজুন (যেমন: Star Jalsha, NTV, 9XM, Sports)…"
              className="w-full rounded-2xl border border-white/10 bg-white/5 py-3 pl-10 pr-9 text-sm text-white outline-none placeholder:text-white/35 focus:border-white/40"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            )}
          </FocusWrap>

          <div className="flex flex-wrap gap-2">
            <Button variant="glass" icon={<Maximize2 className="h-4 w-4" />} onPress={() => box.current?.requestFullscreen?.()} className="text-sm">
              Fullscreen
            </Button>
            {cur && (
              <Button variant="glass" icon={<SkipForward className="h-4 w-4" />} onPress={playNextChannel} className="text-sm">
                পরের চ্যানেল
              </Button>
            )}
            {isAndroid() && cur && (
              <Button variant="glass" icon={<Play className="h-4 w-4" />} onPress={openInVlc} className="text-sm">
                VLC প্লেয়ার
              </Button>
            )}
          </div>
        </div>
      </div>

      <Zone className="no-scrollbar -mx-4 mt-6 flex gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:px-0">
        {cats.map((c) => (
          <Chip key={c} active={c === cat} onPress={() => setCat(c)}>
            {c === 'all' ? `${t('allChannels')} (${channels.length})` : c}
          </Chip>
        ))}
      </Zone>

      <Zone className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(7.25rem,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(8.75rem,1fr))]">
        {list.slice(0, visibleCount).map((c) => (
          <ChannelGridCard key={c.serverId + c.id} c={c} active={!!(cur && keyOf(cur) === keyOf(c))} onSelect={(ch) => void tune(ch, 0, false, false, true)} />
        ))}
      </Zone>
      {visibleCount < list.length && (
        <div ref={moreRef} className="mt-6 flex justify-center">
          <Chip onPress={() => setVisibleCount((v) => Math.min(list.length, v + CH_PAGE))}>আরও চ্যানেল দেখুন ({list.length - visibleCount}+)</Chip>
        </div>
      )}
    </div>
  );
}
