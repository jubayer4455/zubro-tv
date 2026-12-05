import type { Channel } from '@janala/core';
import { Maximize2, Radio, VolumeX } from 'lucide-react';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Chip, Empty, F, Zone } from '../components/ui';
import { Video } from '../components/Video';
import { freshChannelUrl } from '../lib/engine';
import { t, useLang } from '../lib/i18n';
import { isTV } from '../lib/platform';
import { useStore } from '../lib/store';

function ChannelLogo({ c }: { c: Channel }) {
  const [bad, setBad] = useState(false);
  if (!c.logo || bad)
    return <span className="px-2 text-center text-sm font-black leading-tight text-black/70">{c.name.replace(/\b(HD|TV)\b/g, '').trim().slice(0, 14)}</span>;
  return <img src={c.logo} alt="" loading="lazy" onError={() => setBad(true)} className="max-h-[80%] max-w-[85%] object-contain" />;
}

/** "Jamuna TV HD", "JAMUNA TV" … → one key (Bangla letters kept, so Bangla-named channels don't all collapse into one) */
const keyOf = (c: Channel) => c.name.toLowerCase().replace(/[^a-z0-9ঀ-৿]/g, '') || `${c.serverId}|${c.id}`;

export function Live() {
  useLang();
  const nav = useNavigate();
  const all = useStore((s) => s.channels);
  const servers = useStore((s) => s.servers);
  // opens where you left off: same category, same channel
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
  // n changes on every attempt, so a retry with the same URL still restarts the player
  const [play, setPlay] = useState<{ src: string; n: number } | null>(null);
  const [down, setDown] = useState(false);
  const [muted, setMuted] = useState(false);
  /** big channel name after a change, for a few seconds */
  const [banner, setBanner] = useState(false);
  const bannerTimer = useRef<number>();
  /** which copy of the channel is playing (alt = index among its servers) and whether we already asked for a fresh session */
  const attempt = useRef({ key: '', alt: 0, again: false, n: 0 });
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);

  // Only servers that are switched on AND answer on this network. Channels saved from a server that
  // works somewhere else (office ISP, another area) are listed but can never play here.
  const rank = useMemo(() => {
    const m = new Map<string, number>();
    servers
      .filter((s) => s.enabled !== false && s.reachable !== false)
      .sort((a, b) => (a.latencyMs ?? 9e9) - (b.latencyMs ?? 9e9))
      .forEach((s, i) => m.set(s.id, i));
    return m;
  }, [servers]);
  const serverName = (id: string) => servers.find((s) => s.id === id)?.name;

  // same channel on several servers → shown once; the fastest server plays, the others are fallbacks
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
  const list = cat === 'all' ? channels : channels.filter((c) => c.category === cat);

  const tune = async (c: Channel, alt = 0, again = false) => {
    const key = keyOf(c);
    const pick = groups.get(key)?.[alt] ?? c;
    const n = attempt.current.n + 1;
    attempt.current = { key, alt, again, n };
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
    // session tokens on LiveTV panels last minutes → always ask the panel right before playing
    const src = await freshChannelUrl(pick);
    if (attempt.current.n !== n) return; // viewer already switched to something else
    setPlay({ src, n });
  };

  // a stream that fails: once more with a fresh session, then the same channel on the next server, then "off air"
  const onStreamError = () => {
    const a = attempt.current;
    if (!cur || keyOf(cur) !== a.key) return;
    if (!a.again) return void tune(cur, a.alt, true);
    if ((groups.get(a.key)?.length ?? 0) > a.alt + 1) return void tune(cur, a.alt + 1);
    setDown(true);
  };

  useEffect(() => {
    if (cur || !list[0]) return;
    let last: string | null = null;
    try {
      last = localStorage.getItem('janala:live-last');
    } catch {
      /* no storage */
    }
    tune(list.find((c) => keyOf(c) === last) ?? list[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.length]);

  // remote CH+/CH- keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!cur || !list.length) return;
      const i = list.findIndex((c) => keyOf(c) === keyOf(cur));
      if (e.keyCode === 427 || e.key === 'ChannelUp' || e.key === 'PageUp') tune(list[(i + 1) % list.length]);
      else if (e.keyCode === 428 || e.key === 'ChannelDown' || e.key === 'PageDown') tune(list[(i - 1 + list.length) % list.length]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── TV: full-screen picture, channels on top over a see-through bar ──────────────────────
  const tv = isTV();
  const [ui, setUi] = useState(true);
  const uiRef = useRef(true);
  uiRef.current = ui;
  const hideTimer = useRef<number>();
  const showUi = () => {
    setUi(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setUi(false), 6000);
  };
  useEffect(() => {
    if (!tv) return;
    showUi();
    // the remote: bar hidden → ← → change channel at once, ↑ ↓ OK show the bar; bar shown → move around it;
    // RETURN with the bar shown just hides it (a second RETURN leaves Live TV)
    const onKey = (e: KeyboardEvent) => {
      const back = e.keyCode === 10009 || e.keyCode === 461 || e.key === 'Escape' || e.key === 'Backspace';
      const left = e.key === 'ArrowLeft' || e.keyCode === 37;
      const right = e.key === 'ArrowRight' || e.keyCode === 39;
      if (!uiRef.current) {
        if (back) return; // let the app go back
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
  // when the bar appears, the remote starts on the channel that is playing
  useEffect(() => {
    if (tv && ui && cur) setTimeout(() => setFocus('CH:' + keyOf(cur)), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui]);

  if (!channels.length) return <Empty icon={<Radio className="h-8 w-8" />} title={t('emptyTitle')} sub={t('emptySub')} action={<Button autoFocus onPress={() => nav('/servers')}>{t('addServer')}</Button>} />;

  if (tv)
    return (
      <div className="fixed inset-0 z-50 bg-black">
        {play && !down && (
          <Video key={play.n} ref={video} src={play.src} hls className="h-full w-full object-contain" onError={onStreamError} onMuted={() => setMuted(true)} onPlaying={() => setMuted(!!video.current?.muted)} />
        )}
        {down && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-xl text-white/70">
            <div>
              <Radio className="mx-auto mb-3 h-12 w-12 opacity-60" />
              {t('offAir')}
            </div>
          </div>
        )}
        {!ui && banner && cur && (
          <div key={keyOf(cur)} className="absolute left-10 top-8 flex items-center gap-4 rounded-2xl bg-black/70 px-5 py-3">
            <div className="flex h-14 w-24 items-center justify-center overflow-hidden rounded-xl bg-white">
              <ChannelLogo c={cur} />
            </div>
            <span className="text-2xl font-bold">{cur.name}</span>
          </div>
        )}
        <Zone trap className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-10 pb-8 pt-20 ${ui ? '' : 'hidden'}`}>
          {cur && (
            <div className="mb-4 flex items-center gap-3 text-lg font-semibold">
              <span className="h-2.5 w-2.5 rounded-full bg-brand" /> LIVE · {cur.name}
              {serverName(cur.serverId) && <span className="text-base font-normal text-white/50">· {serverName(cur.serverId)}</span>}
            </div>
          )}
          <Zone className="no-scrollbar flex gap-2 overflow-x-auto py-1">
            {cats.map((c) => (
              <Chip key={c} active={c === cat} big onPress={() => setCat(c)}>
                {c === 'all' ? t('allChannels') : c}
              </Chip>
            ))}
          </Zone>
          <Zone className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto py-2">
            {list.map((c) => (
              <F
                key={c.serverId + c.id}
                focusKey={'CH:' + keyOf(c)}
                onPress={() => (tune(c), showUi())}
                className={`flex w-32 shrink-0 flex-col items-center gap-1 rounded-xl p-1.5 ${cur && keyOf(cur) === keyOf(c) ? 'bg-brand/80' : 'bg-black/40'} [&.is-focused]:bg-white [&.is-focused]:text-black`}
              >
                <div className="flex h-16 w-full items-center justify-center overflow-hidden rounded-lg bg-white">
                  <ChannelLogo c={c} />
                </div>
                <span className="w-full truncate text-center text-sm font-bold">{c.name}</span>
              </F>
            ))}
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
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/10">
          {play && !down && (
            <Video key={play.n} ref={video} src={play.src} hls className="h-full w-full object-contain" onError={onStreamError} onMuted={() => setMuted(true)} onPlaying={() => setMuted(!!video.current?.muted)} />
          )}
          {down && (
            <div className="absolute inset-0 grid place-items-center p-6 text-center text-white/70">
              <div>
                <Radio className="mx-auto mb-3 h-10 w-10 opacity-60" />
                {t('offAir')}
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
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 text-sm font-semibold backdrop-blur">
              <span className="h-2 w-2 animate-pulse rounded-full bg-brand" /> LIVE · {cur.name}
              {serverName(cur.serverId) && <span className="font-normal text-white/50">· {serverName(cur.serverId)}</span>}
            </div>
          )}
        </div>
        <div className="flex flex-col justify-end gap-3">
          <h1 className="text-3xl font-black md:text-4xl">{t('live')}</h1>
          <p className="text-white/50">
            {channels.length} channels · CH+ / CH−
          </p>
          <Button variant="glass" icon={<Maximize2 className="h-5 w-5" />} onPress={() => box.current?.requestFullscreen?.()} className="self-start">
            Fullscreen
          </Button>
        </div>
      </div>
      <Zone className="no-scrollbar -mx-4 mt-6 flex gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:px-0">
        {cats.map((c) => (
          <Chip key={c} active={c === cat} onPress={() => setCat(c)}>
            {c === 'all' ? t('allChannels') : c}
          </Chip>
        ))}
      </Zone>
      <Zone className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(8.75rem,1fr))]">
        {list.map((c) => (
          <F
            key={c.serverId + c.id}
            onPress={() => tune(c)}
            className={`group flex flex-col items-center gap-2 rounded-2xl p-3 transition-transform duration-200 hover:-translate-y-1 ${cur && keyOf(cur) === keyOf(c) ? 'bg-white/15 ring-2 ring-brand' : 'bg-white/5 hover:bg-white/10'} [&.is-focused]:scale-105 [&.is-focused]:bg-white [&.is-focused]:text-black`}
          >
            <div className="grid aspect-video w-full place-items-center overflow-hidden rounded-xl bg-white">
              <ChannelLogo c={c} />
            </div>
            <span className="line-clamp-1 text-xs font-semibold">{c.name}</span>
          </F>
        ))}
      </Zone>
    </div>
  );
}
