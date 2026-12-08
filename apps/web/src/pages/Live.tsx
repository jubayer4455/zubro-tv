import { isPrivateIPv4, type Channel } from '@janala/core';
import { ArrowLeft, ExternalLink, Maximize2, Play, Radio, RefreshCw, Search, SkipForward, VolumeX, X } from 'lucide-react';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Chip, Empty, F, FocusWrap, Zone } from '../components/ui';
import { Video } from '../components/Video';
import { directoryBase } from '../lib/directory';
import { freshChannelUrl, syncAdminNow } from '../lib/engine';
import { t, useLang } from '../lib/i18n';
import { openExternal, playNative, pushBackHandler } from '../lib/native';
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

const DESKTOP_PAGE = 84;
const TV_PAGE = 32;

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
  const lang = useLang();
  const nav = useNavigate();
  const tv = isTV();
  const pageStep = tv ? TV_PAGE : DESKTOP_PAGE;

  const all = useStore((s) => s.channels);
  const servers = useStore((s) => s.servers);
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [visibleCount, setVisibleCount] = useState(pageStep);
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
  const zapTimer = useRef<number>();
  const attempt = useRef({ key: '', alt: 0, proxied: false, again: false, n: 0 });
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);

  const exitLive = useCallback(() => {
    if (window.history.length > 1) nav(-1);
    else nav('/', { replace: true });
  }, [nav]);

  // Defer background playlist sync when channels are already cached so TV video decode & remote focus never stutter on mount
  useEffect(() => {
    const delay = all.length ? (tv ? 5000 : 1200) : 0;
    const timer = window.setTimeout(() => void syncAdminNow(), delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => clearTimeout(zapTimer.current), []);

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

  // Reset windowed render slice on filter/search change, while keeping current channel inside the rendered slice
  useEffect(() => {
    const idx = cur ? list.findIndex((c) => keyOf(c) === keyOf(cur)) : -1;
    setVisibleCount(idx >= 0 ? Math.min(list.length, Math.max(pageStep, idx + 18)) : pageStep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat, deferredQuery, pageStep]);

  // Whenever `cur` moves past the currently rendered window (e.g. rapid remote channel surfing), expand window cleanly
  useEffect(() => {
    if (!cur || !list.length) return;
    const idx = list.findIndex((c) => keyOf(c) === keyOf(cur));
    if (idx >= visibleCount - 6) {
      setVisibleCount((v) => Math.min(list.length, Math.max(v, idx + pageStep)));
    }
  }, [cur, list, visibleCount, pageStep]);

  useEffect(() => {
    const el = moreRef.current;
    if (!el || visibleCount >= list.length || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((v) => Math.min(list.length, v + pageStep));
        }
      },
      { rootMargin: '480px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visibleCount, list.length, pageStep]);

  const requestedKey = useRef<string | null>((() => {
    try {
      return localStorage.getItem('janala:live-last');
    } catch {
      return null;
    }
  })());

  const tune = async (c: Channel, alt = 0, proxied = false, again = false, fromUser = false, rapidZap = false) => {
    const key = keyOf(c);
    if (fromUser) requestedKey.current = null;
    const pick = groups.get(key)?.[alt] ?? c;
    const n = attempt.current.n + 1;
    attempt.current = { key, alt, proxied, again, n };
    clearTimeout(zapTimer.current);
    setDown(false);
    setMuted(false);
    setCur(pick);
    setBanner(true);
    clearTimeout(bannerTimer.current);
    bannerTimer.current = window.setTimeout(() => setBanner(false), 3800);
    try {
      localStorage.setItem('janala:live-last', keyOf(pick));
    } catch {
      /* no storage */
    }

    const attach = async () => {
      const rawSrc = await freshChannelUrl(pick);
      if (attempt.current.n !== n) return;
      const forceHttpsProxy = platform() === 'web' && window.location.protocol === 'https:' && rawSrc.startsWith('http://') && isPublicStream(rawSrc);
      const useProxy = (proxied || forceHttpsProxy || !!pick.ua) && isPublicStream(rawSrc);
      const src = useProxy ? buildProxyStreamUrl(rawSrc, pick.ua) : rawSrc;
      setPlay({ src, n });
    };

    if (rapidZap) {
      // Debounce decoder teardown/creation during rapid D-pad channel surfing so TVs never freeze
      zapTimer.current = window.setTimeout(() => void attach(), 160);
    } else {
      await attach();
    }
  };

  // Fast failover sequence: on Android native WebView CORS doesn't apply, so skip slow double-proxy retries on dead streams
  const onStreamError = () => {
    const a = attempt.current;
    if (!cur || keyOf(cur) !== a.key) return;
    const needsCorsFallback = platform() === 'web' || !!cur.ua;
    if (!a.proxied && needsCorsFallback && isPublicStream(cur.url)) return void tune(cur, a.alt, true, a.again);
    if (!a.again && !tv) return void tune(cur, a.alt, a.proxied, true);
    if ((groups.get(a.key)?.length ?? 0) > a.alt + 1) return void tune(cur, a.alt + 1, false, false);
    setDown(true);
  };

  const playNextChannel = () => {
    if (!list.length) return;
    const i = cur ? list.findIndex((x) => keyOf(x) === keyOf(cur)) : -1;
    void tune(list[(i + 1) % list.length], 0, false, false, true);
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

  // Desktop / Non-TV ChannelUp / ChannelDown shortcut
  useEffect(() => {
    if (tv) return;
    const onKey = (e: KeyboardEvent) => {
      if (!cur || !list.length) return;
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'INPUT') return;
      const i = list.findIndex((c) => keyOf(c) === keyOf(cur));
      if (e.keyCode === 427 || e.key === 'ChannelUp' || e.key === 'PageUp') void tune(list[(i + 1) % list.length], 0, false, false, true, true);
      else if (e.keyCode === 428 || e.key === 'ChannelDown' || e.key === 'PageDown') void tune(list[(i - 1 + list.length) % list.length], 0, false, false, true, true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── Dedicated Zero-Lag TV Remote State & Focus Management ──
  const [ui, setUi] = useState(true);
  const uiRef = useRef(true);
  uiRef.current = ui;
  const downRef = useRef(false);
  downRef.current = down;
  const hideTimer = useRef<number>();

  const bumpHideTimer = useCallback(() => {
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setUi(false), 8000);
  }, []);

  const showUi = useCallback(() => {
    if (!uiRef.current) setUi(true);
    bumpHideTimer();
  }, [bumpHideTimer]);

  const tuneRef = useRef(tune);
  tuneRef.current = tune;
  const listRef = useRef(list);
  listRef.current = list;
  const curRef = useRef(cur);
  curRef.current = cur;

  // Unified Back button: 1st press closes the TV channel drawer; 2nd press exits Live TV cleanly (works on Android hardware Back + TV remotes)
  useEffect(() => {
    if (!tv) return;
    return pushBackHandler(() => {
      if (uiRef.current && !downRef.current) {
        clearTimeout(hideTimer.current);
        setUi(false);
        return true;
      }
      return false;
    });
  }, [tv]);

  useEffect(() => {
    if (!tv) return;
    bumpHideTimer();
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const c = e.keyCode;
      const isBack = c === 10009 || c === 461 || k === 'GoBack' || k === 'BrowserBack' || k === 'Escape' || k === 'Backspace';
      if (isBack) return; // Handled cleanly by unified onBack / pushBackHandler

      const chNext = c === 427 || k === 'ChannelUp' || k === 'PageUp';
      const chPrev = c === 428 || k === 'ChannelDown' || k === 'PageDown';
      if (chNext || chPrev) {
        e.preventDefault();
        e.stopPropagation();
        const l = listRef.current;
        const curr = curRef.current;
        if (!l.length) return;
        const i = curr ? l.findIndex((x) => keyOf(x) === keyOf(curr)) : 0;
        void tuneRef.current(l[(i + (chNext ? 1 : -1) + l.length) % l.length], 0, false, false, true, true);
        if (uiRef.current) bumpHideTimer();
        return;
      }

      if (downRef.current) return; // Let Norigin spatial navigation operate the Off-Air recovery buttons

      // Full-screen watching (!ui): arrows zap channels instantaneously without mounting the drawer; OK opens the drawer
      if (!uiRef.current) {
        const prev = k === 'ArrowLeft' || c === 37 || k === 'ArrowDown' || c === 40;
        const next = k === 'ArrowRight' || c === 39 || k === 'ArrowUp' || c === 38;
        const ok = k === 'Enter' || k === ' ' || c === 13 || c === 23;
        if (prev || next) {
          e.preventDefault();
          e.stopPropagation();
          const l = listRef.current;
          const curr = curRef.current;
          if (!l.length) return;
          const i = curr ? l.findIndex((x) => keyOf(x) === keyOf(curr)) : 0;
          void tuneRef.current(l[(i + (next ? 1 : -1) + l.length) % l.length], 0, false, false, true, true);
          return;
        }
        if (ok) {
          e.preventDefault();
          e.stopPropagation();
          showUi();
          return;
        }
        return;
      }

      // Drawer is open: keep it awake without triggering redundant state re-renders
      bumpHideTimer();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      clearTimeout(hideTimer.current);
    };
  }, [tv, bumpHideTimer, showUi]);

  const focusTarget = tv && ui && !down && list.length > 0 ? (cur && list.find((x) => keyOf(x) === keyOf(cur))) ?? list[0] : null;
  const focusTargetIdx = focusTarget ? list.indexOf(focusTarget) : -1;
  const focusTargetMounted = focusTargetIdx >= 0 && focusTargetIdx < visibleCount;

  // Deterministically lock TV remote spatial focus onto the active control whenever the drawer or Off-Air screen opens
  useEffect(() => {
    if (!tv) return;
    let raf = 0;
    let t2: number | undefined;
    if (down) {
      raf = requestAnimationFrame(() => {
        try {
          setFocus('TV_NEXT_CH');
        } catch {}
      });
      t2 = window.setTimeout(() => {
        try {
          setFocus('TV_NEXT_CH');
        } catch {}
      }, 70);
    } else if (ui && focusTarget && focusTargetMounted) {
      const fkey = 'CH:' + keyOf(focusTarget);
      raf = requestAnimationFrame(() => {
        try {
          setFocus(fkey);
        } catch {}
      });
      t2 = window.setTimeout(() => {
        try {
          setFocus(fkey);
        } catch {}
      }, 70);
    }
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tv, ui, down, focusTargetMounted]);

  if (!channels.length)
    return (
      <Empty
        icon={<Radio className="h-8 w-8" />}
        title={t('emptyTitle')}
        sub={t('emptySub')}
        action={
          <Zone className="flex flex-wrap justify-center gap-3">
            <Button autoFocus icon={<RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />} onPress={manualSync}>
              চ্যানেল সিঙ্ক করুন
            </Button>
            <Button variant="glass" onPress={() => nav('/servers')}>
              {t('addServer')}
            </Button>
            {tv && (
              <Button variant="ghost" icon={<ArrowLeft className="h-4 w-4" />} onPress={exitLive}>
                {t('back')}
              </Button>
            )}
          </Zone>
        }
      />
    );

  if (tv)
    return (
      <div className="fixed inset-0 z-50 bg-black" onClick={() => !down && showUi()}>
        {play && !down && (
          <Video
            key={play.n}
            ref={video}
            src={play.src}
            hls
            stallMs={5500}
            className="h-full w-full object-contain"
            onError={onStreamError}
            onMuted={() => setMuted(true)}
            onPlaying={() => setMuted(!!video.current?.muted)}
          />
        )}

        {down && (
          <Zone focusKey="TV_OFFAIR" trap className="absolute inset-0 grid place-items-center bg-black/85 p-6 text-center text-xl text-white/85">
            <div className="space-y-5">
              <Radio className="mx-auto h-12 w-12 opacity-60" />
              <div className="text-2xl font-bold">{cur?.name}</div>
              <p className="text-white/65">{t('offAir')}</p>
              <div className="flex flex-wrap justify-center gap-3">
                <Button autoFocus focusKey="TV_NEXT_CH" icon={<SkipForward className="h-5 w-5" />} onPress={playNextChannel}>
                  পরবর্তী চ্যানেল
                </Button>
                {isAndroid() && (
                  <Button focusKey="TV_VLC_CH" variant="glass" icon={<Play className="h-5 w-5" />} onPress={openInVlc}>
                    ZUBRO VLC প্লেয়ারে চালান
                  </Button>
                )}
                <Button focusKey="TV_OPEN_LIST" variant="glass" onPress={() => (setDown(false), showUi())}>
                  চ্যানেল তালিকা
                </Button>
                <Button focusKey="TV_EXIT_CH" variant="ghost" icon={<ArrowLeft className="h-5 w-5" />} onPress={exitLive}>
                  {t('back')}
                </Button>
              </div>
            </div>
          </Zone>
        )}

        {!ui && !down && banner && cur && (
          <div key={keyOf(cur)} className="pointer-events-none absolute left-10 top-8 flex items-center gap-4 rounded-2xl bg-black/80 px-5 py-3 shadow-2xl">
            <div className="flex h-14 w-24 items-center justify-center overflow-hidden rounded-xl bg-white p-1">
              <ChannelLogo c={cur} />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-bd-green">
                <span className="h-2 w-2 rounded-full bg-brand" /> LIVE TV
              </div>
              <div className="text-2xl font-black">{cur.name}</div>
            </div>
          </div>
        )}

        {ui && !down && (
          <Zone focusKey="TV_LIVE_UI" trap className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/90 to-transparent px-10 pb-8 pt-20">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Button variant="glass" icon={<ArrowLeft className="h-4 w-4" />} onPress={exitLive} className="px-4 py-2 text-sm">
                  {t('back')}
                </Button>
                {cur && (
                  <div className="flex items-center gap-2.5 text-lg font-bold">
                    <span className="h-2.5 w-2.5 rounded-full bg-brand" /> LIVE · {cur.name}
                    {serverName(cur.serverId) && <span className="text-base font-normal text-white/50">· {serverName(cur.serverId)}</span>}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="glass" icon={<SkipForward className="h-4 w-4" />} onPress={playNextChannel} className="px-4 py-2 text-sm">
                  পরের চ্যানেল
                </Button>
                {isAndroid() && cur && (
                  <Button variant="glass" icon={<Play className="h-4 w-4" />} onPress={openInVlc} className="px-4 py-2 text-sm">
                    VLC প্লেয়ার
                  </Button>
                )}
                <Button variant="glass" icon={<RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />} onPress={manualSync} className="px-4 py-2 text-sm">
                  সিঙ্ক
                </Button>
                {muted && (
                  <Button
                    variant="primary"
                    icon={<VolumeX className="h-4 w-4" />}
                    onPress={() => {
                      if (video.current) video.current.muted = false;
                      setMuted(false);
                    }}
                    className="px-4 py-2 text-sm"
                  >
                    {t('tapSound')}
                  </Button>
                )}
              </div>
            </div>

            <Zone className="no-scrollbar flex gap-2 overflow-x-auto py-1">
              {cats.map((c) => (
                <Chip
                  key={c}
                  active={c === cat}
                  big
                  onPress={() => {
                    setCat(c);
                    bumpHideTimer();
                  }}
                >
                  {c === 'all' ? `${t('allChannels')} (${channels.length})` : c}
                </Chip>
              ))}
            </Zone>

            <Zone className="no-scrollbar mt-3 flex gap-2 overflow-x-auto py-2">
              {list.slice(0, visibleCount).map((c, idx) => {
                const isActive = !!(cur && keyOf(cur) === keyOf(c));
                return (
                  <F
                    key={c.serverId + c.id}
                    focusKey={'CH:' + keyOf(c)}
                    autoFocus={isActive}
                    onFocused={() => {
                      if (idx >= visibleCount - 8 && visibleCount < list.length) {
                        setVisibleCount((v) => Math.min(list.length, v + TV_PAGE));
                      }
                    }}
                    onPress={() => {
                      void tune(c, 0, false, false, true);
                      bumpHideTimer();
                    }}
                    className={`flex w-36 shrink-0 flex-col items-center gap-1.5 rounded-2xl p-2 ${
                      isActive ? 'bg-brand/85 ring-2 ring-white/70' : 'bg-white/10'
                    } [&.is-focused]:scale-105 [&.is-focused]:bg-white [&.is-focused]:text-black [&.is-focused]:ring-4 [&.is-focused]:ring-brand`}
                  >
                    <div className="flex h-16 w-full items-center justify-center overflow-hidden rounded-xl bg-white p-1">
                      <ChannelLogo c={c} />
                    </div>
                    <span className="w-full truncate text-center text-sm font-bold">{c.name}</span>
                  </F>
                );
              })}
            </Zone>

            <p className="mt-2.5 text-sm text-white/55">
              {lang === 'bn'
                ? 'টিপস: রিমোটের OK চাপলে তালিকা খুলবে · ফুল-স্ক্রিনে ← → বা ↑ ↓ চাপলে সাথে সাথে চ্যানেল বদলাবে · Back চাপলে তালিকা বন্ধ / বের হওয়া যাবে'
                : 'Tip: Press OK for channel list · In fullscreen press ← → or ↑ ↓ to switch channels · Press Back to hide list or exit'}
            </p>
          </Zone>
        )}

        {!ui && muted && !down && (
          <div className="pointer-events-none absolute right-10 top-8 rounded-2xl bg-black/75 px-4 py-2.5 text-sm font-semibold text-white/90">
            🔇 OK চেপে সাউন্ড চালু করুন
          </div>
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
          <Chip onPress={() => setVisibleCount((v) => Math.min(list.length, v + DESKTOP_PAGE))}>আরও চ্যানেল দেখুন ({list.length - visibleCount}+)</Chip>
        </div>
      )}
    </div>
  );
}
