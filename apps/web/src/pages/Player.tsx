import type { MediaFile } from '@janala/core';
import { AlertTriangle, ArrowLeft, Captions, Check, ExternalLink, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Shuffle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { Button, F, Zone } from '../components/ui';
import { Video, type Track, type Tracks } from '../components/Video';
import { GestureLayer } from '../components/GestureLayer';
import { saveProgress } from '../lib/engine';
import { t } from '../lib/i18n';
import { openExternal, playNative } from '../lib/native';
import { onlineSubs, type OnlineSub } from '../lib/onlineSubs';
import { isAndroid, isTV } from '../lib/platform';
import { settings } from '../lib/settings';
import { useStore } from '../lib/store';

export interface Playback {
  file: MediaFile;
  alternatives: MediaFile[];
  title: string;
  label: string;
  progressKey: string;
  poster?: string;
  imdbId?: string;
  type?: 'movie' | 'series';
  season?: number;
  episode?: number;
  /** the following episode of a series, if there is one */
  next?: () => Playback | null;
}

let current: Playback | null = null;
export function setPlayback(p: Playback) {
  current = p;
}

const langOf = (label: string) => (/english|\beng?\b/i.test(label) ? 'eng' : /বাংলা|bangla|bengali/i.test(label) ? 'ben' : /hindi/i.test(label) ? 'hin' : undefined);

/** how far one press jumps: the longer ← / → is held, the bigger the jump (10 s → 30 s → 1 min → 5 min) */
function jumpFor(held: number, dur: number) {
  const step = held < 4 ? 10 : held < 10 ? 30 : held < 18 ? 60 : 300;
  return Math.min(step, Math.max(10, dur / 20));
}

/**
 * Progress bar the remote can use: ↑ from the buttons lands on it, ← → move a marker (hold = bigger jumps)
 * with the target time shown above it, and the video jumps there when you stop (or press OK).
 * Waiting until you stop means no re-buffering on every single press.
 */
function SeekBar({ pos, dur, onSeek }: { pos: number; dur: number; onSeek: (t: number) => void }) {
  const [target, setTarget] = useState<number | null>(null);
  const targetRef = useRef<number | null>(null);
  const timer = useRef<number>();
  const commit = () => {
    clearTimeout(timer.current);
    if (targetRef.current !== null) onSeek(targetRef.current);
    targetRef.current = null;
    setTarget(null);
  };
  const { ref, focused } = useFocusable({
    onArrowPress: (dir: string, _props: object, details: { pressedKeys?: Record<string, number> }) => {
      if (dir !== 'left' && dir !== 'right') {
        commit();
        return true; // ↑ ↓ leave the bar as usual
      }
      if (!dur) return false;
      const held = details?.pressedKeys?.[dir] ?? 1;
      const from = targetRef.current ?? pos;
      const next = Math.min(Math.max(0, from + (dir === 'left' ? -1 : 1) * jumpFor(held, dur)), Math.max(0, dur - 1));
      targetRef.current = next;
      setTarget(next);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(commit, 900);
      return false;
    },
    onEnterPress: commit,
    onBlur: commit,
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  const pct = (x: number) => (dur ? Math.min(100, (x / dur) * 100) : 0);
  const shown = target ?? pos;
  return (
    <div
      ref={ref}
      className={`relative cursor-pointer py-3 ${focused ? 'is-focused' : ''}`}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (dur && r.width) onSeek(((e.clientX - r.left) / r.width) * dur);
      }}
    >
      <div className={`relative w-full rounded-full bg-white/25 ${focused ? 'h-2.5' : 'h-1.5'}`}>
        <div className="absolute left-0 top-0 h-full rounded-full bg-brand" style={{ width: pct(pos) + '%' }} />
        {target !== null && <div className="absolute top-0 h-full rounded-full bg-white/60" style={{ left: pct(Math.min(pos, target)) + '%', width: Math.abs(pct(target) - pct(pos)) + '%' }} />}
        <div
          className={`absolute top-1/2 rounded-full bg-white shadow ${focused ? 'h-6 w-6' : 'h-3.5 w-3.5'}`}
          style={{ left: pct(shown) + '%', transform: 'translate(-50%, -50%)' }}
        />
      </div>
      {focused && (
        <div className="pointer-events-none absolute bottom-full mb-1 rounded-lg bg-white px-3 py-1.5 text-lg font-bold tabular-nums text-black" style={{ left: pct(shown) + '%', transform: 'translateX(-50%)' }}>
          {fmt(shown)}
          {target !== null && <span className="ml-2 text-sm font-semibold text-black/60">{target >= pos ? '+' : '−'}{fmt(Math.abs(target - pos))}</span>}
        </div>
      )}
    </div>
  );
}

function fmt(s: number) {
  if (!isFinite(s)) return '0:00';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
}

function TracksMenu({ tracks, onClose }: { tracks: Tracks | null; onClose: () => void }) {
  const loadFile = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.srt,.vtt,.ass,.ssa';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (f && tracks) tracks.addSubFile(f.name.replace(/\.(srt|vtt|ass|ssa)$/i, ''), await f.text());
    };
    inp.click();
  };
  const subOpts = [{ id: 'off', label: t('off'), on: !tracks?.subs.some((x) => x.on) }, ...(tracks?.subs ?? [])];
  // plain function (not a component): the remote's focus survives re-renders
  // active choice = red with ✓ · remote cursor = white — so you always see both
  const col = (title: string, opts: Track[], pick: (id: string) => void, focusFirst: boolean, empty?: string) => (
    <div className="min-w-[11rem]">
      <div className="mb-2 text-xs font-bold uppercase tracking-wider text-white/50">{title}</div>
      <div className="flex flex-col gap-1">
        {opts.map((o) => (
          <F
            key={o.id}
            autoFocus={focusFirst && o.on}
            onPress={() => pick(o.id)}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-left text-sm ${o.on ? 'bg-brand font-semibold text-white' : 'text-white/80 hover:bg-white/10'} [&.is-focused]:bg-white [&.is-focused]:text-black`}
          >
            {o.on ? <Check className="h-4 w-4 shrink-0" /> : <span className="h-4 w-4 shrink-0" />}
            <span className="truncate">{o.label}</span>
          </F>
        ))}
        {!opts.length && empty && <p className="max-w-[12rem] px-1 text-xs text-white/50">{empty}</p>}
      </div>
    </div>
  );
  return (
    <Zone trapVertical className="absolute bottom-28 right-4 z-10 flex max-h-[60vh] max-w-[calc(100vw-2rem)] gap-6 overflow-auto rounded-2xl bg-neutral-900/95 p-5 shadow-2xl backdrop-blur animate-popIn md:right-8" >
      {col(
        t('subtitle'),
        subOpts,
        (id) => {
          tracks?.setSub(id);
          settings.set({ subLang: id === 'off' ? 'off' : (tracks?.subs.find((x) => x.id === id)?.lang ?? settings.get().subLang) });
        },
        true,
      )}
      {col(t('audio'), (tracks?.audio.length ?? 0) > 1 ? tracks!.audio : [], (id) => tracks!.setAudio(id), false, t('oneAudio'))}
      <div className="flex flex-col justify-end gap-2">
        {!isTV() && (
          <Button variant="glass" className="text-sm" onPress={loadFile}>
            {t('loadSubtitle')}
          </Button>
        )}
        <p className="max-w-[12rem] text-xs text-white/50">{t('tracksHint')}</p>
        <Button variant="ghost" className="text-sm" onPress={onClose}>
          {t('close')}
        </Button>
      </div>
    </Zone>
  );
}

export function Player() {
  const nav = useNavigate();
  const pb = current;
  const [file, setFile] = useState<MediaFile | undefined>(pb?.file);
  const [tried, setTried] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ui, setUi] = useState(true);
  const [menu, setMenu] = useState(false);
  const [bright, setBright] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [speedMenu, setSpeedMenu] = useState(false);
  const [native, setNative] = useState(false);
  const [tracks, setTracks] = useState<Tracks | null>(null);
  const [online, setOnline] = useState<OnlineSub[]>([]);
  useEffect(() => {
    if (!pb?.imdbId) return;
    let alive = true;
    onlineSubs(pb.imdbId, pb.type ?? 'movie', pb.season, pb.episode).then((l) => alive && setOnline(l));
    return () => {
      alive = false;
    };
  }, [pb?.imdbId, pb?.season, pb?.episode]);
  const allSubs = useMemo(() => [...(file?.subs ?? []).map((x) => ({ ...x, lang: langOf(x.label) })), ...online], [file, online]);
  const subPref = settings.get().subLang;
  const autoSub = subPref === 'off' ? [] : subPref === 'auto' ? ['eng', 'ben'] : [subPref, ...(subPref === 'eng' ? [] : ['eng'])];
  const clickTimer = useRef<number>();
  const [full, setFull] = useState(false);
  const [flash, setFlash] = useState<{ id: number; playing: boolean } | null>(null);
  const v = useRef<HTMLVideoElement | null>(null);
  const hideTimer = useRef<number>();
  /** is the control bar visible right now? (read inside the key handler) */
  const barShownRef = useRef(true);
  /** how long ← / → has been held (for bigger jumps) */
  const heldRef = useRef(0);
  barShownRef.current = ui || !playing || menu || speedMenu;
  const startAt = useRef(pb ? useStore.getState().progress[pb.progressKey]?.pos ?? 0 : 0);
  const last = useRef<{ pos: number; dur: number } | null>(null);

  // Remember where you stopped: every 5 s, when paused, and the moment you leave the player.
  useEffect(() => {
    if (!pb) return;
    const save = (flush = false) => {
      const l = last.current;
      if (l && l.pos > 3) saveProgress(pb.progressKey, { pos: l.pos, dur: l.dur, at: Date.now(), label: pb.label }, flush);
    };
    const id = window.setInterval(save, 5000);
    const onHide = () => save(true);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      save(true);
      clearInterval(id);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const poke = useCallback(() => {
    setUi(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setUi(false), 3500);
  }, []);

  useEffect(() => {
    if (!pb) {
      nav('/', { replace: true });
      return;
    }
    if (settings.get().externalPlayer || pb.file.format === 'web') {
      openExternal(pb.file.url, pb.title).then(() => nav(-1));
    } else if (isAndroid() && settings.get().nativePlayer !== false) {
      // Android phone / TV: Janala's own ExoPlayer — plays MKV/HEVC and switches embedded audio & subtitles
      setNative(true);
      const withOnline = pb.imdbId ? Promise.race([onlineSubs(pb.imdbId, pb.type ?? 'movie', pb.season, pb.episode), new Promise<OnlineSub[]>((ok) => setTimeout(() => ok([]), 4000))]) : Promise.resolve([] as OnlineSub[]);
      const run = (p: Playback, extra: OnlineSub[], from: number): Promise<void> =>
        playNative({ url: p.file.url, title: p.label || p.title, startSec: from, engine: settings.get().playerEngine, subs: [...(p.file.subs ?? []), ...extra], hasNext: !!p.next?.(), lang: settings.get().lang }).then((r) => {
          if (!r) return setNative(false); // plugin missing (old APK) → web player
          if (r.position > 3) saveProgress(p.progressKey, { pos: r.position, dur: r.duration, at: Date.now(), label: p.label }, true);
          // "Next Ep." button or the episode ended → straight into the next one
          const n = r.reason === 'next' ? p.next?.() : null;
          if (n) {
            setPlayback(n);
            return (n.imdbId ? onlineSubs(n.imdbId, n.type ?? 'series', n.season, n.episode).catch(() => [] as OnlineSub[]) : Promise.resolve([] as OnlineSub[])).then((x) => run(n, x, 0));
          }
          return done(r);
        });
      const done = (r: { position: number; duration: number; reason: string }) => {
        if (r.reason === 'unseekable') {
          // ExoPlayer can't seek this file — continue in the web player at the same spot
          startAt.current = r.position;
          return setNative(false);
        }
        if (r.reason.startsWith('error')) setError(true);
        else nav(-1);
      };
      withOnline.then((extra) => run(pb, extra, startAt.current));
    }
    poke();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleFull = useCallback(() => {
    const d = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
    const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (document.fullscreenElement || d.webkitFullscreenElement) (document.exitFullscreen?.() ?? d.webkitExitFullscreen?.());
    else (root.requestFullscreen?.() ?? root.webkitRequestFullscreen?.())?.catch?.(() => {});
  }, []);
  useEffect(() => {
    const on = () => setFull(!!(document.fullscreenElement || (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement));
    document.addEventListener('fullscreenchange', on);
    document.addEventListener('webkitfullscreenchange', on);
    return () => {
      document.removeEventListener('fullscreenchange', on);
      document.removeEventListener('webkitfullscreenchange', on);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = v.current;
      if (!el) return;
      // controls on screen → ← → move between the buttons (subtitles, audio, VLC …) like everywhere else;
      // controls hidden → ← → jump 10 s (the remote's ⏪ ⏩ keys always jump)
      const barShown = barShownRef.current;
      poke();
      const k = e.key;
      const c = e.keyCode;
      if (barShown && (k === 'ArrowLeft' || k === 'ArrowRight' || c === 37 || c === 39)) return;
      const isJump = k === 'ArrowLeft' || k === 'ArrowRight' || c === 412 || c === 417;
      heldRef.current = isJump && e.repeat ? heldRef.current + 1 : 0;
      const jump = jumpFor(heldRef.current, el.duration || 0);
      if (k === 'ArrowLeft' || c === 412) el.currentTime = Math.max(0, el.currentTime - jump);
      else if (k === 'ArrowRight' || c === 417) el.currentTime = Math.min(el.duration || 1e9, el.currentTime + jump);
      else if (k === ' ' || k === 'MediaPlayPause' || c === 10252 || c === 179) el.paused ? el.play() : el.pause();
      else if ((k === 'f' || k === 'F') && !e.ctrlKey) toggleFull();
      else if (k === '>' || k === '.') setSpeed((x) => Math.min(2, Math.round((x + 0.25) * 4) / 4));
      else if (k === '<' || k === ',') setSpeed((x) => Math.max(0.5, Math.round((x - 0.25) * 4) / 4));
      else if (c === 415 || k === 'MediaPlay') el.play();
      else if (c === 19 || k === 'MediaPause') el.pause();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [poke, toggleFull]);

  if (!pb || !file) return null;
  if (native && !error) return <div className="fixed inset-0 z-50 bg-black" />;

  const next = pb.alternatives.find((f) => f.url !== file.url && !tried.includes(f.url));
  const failover = () => {
    if (next) {
      setTried([...tried, file.url]);
      setFile(next);
      setError(false);
    } else setError(true);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black" onMouseMove={poke} onClick={poke}>
      <Video
        ref={v}
        key={file.url}
        src={file.url}
        hls={file.format === 'hls'}
        startAt={startAt.current}
        poster={pb.poster}
        className="h-full w-full bg-black object-contain"
        style={bright !== 1 ? { filter: `brightness(${bright})` } : undefined}
        rate={speed}
        subs={allSubs}
        autoSub={autoSub}
        onTracks={setTracks}
        onError={failover}
        onState={(p) => {
          setPlaying(p);
          setFlash({ id: Date.now(), playing: p });
          if (!p && last.current && pb) saveProgress(pb.progressKey, { ...last.current, at: Date.now(), label: pb.label });
        }}
        onTime={(p, d) => {
          setPos(p);
          setDur(d);
          if (d && p > 0) last.current = { pos: p, dur: d };
        }}
      />

      {/* tap / swipe / double-tap gestures (mouse: click = play-pause, double-click = fullscreen) */}
      <GestureLayer
        video={v}
        uiVisible={ui}
        onShowUi={() => (menu ? setMenu(false) : poke())}
        onToggleFull={toggleFull}
        brightness={bright}
        onBrightness={setBright}
      />

      {flash && !error && (
        <div key={flash.id} className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="grid h-24 w-24 place-items-center rounded-full bg-black/50 backdrop-blur" style={{ animation: 'popIn .35s ease-out both, fadeOut .5s ease-in .45s forwards' }}>
            {flash.playing ? <Play className="h-10 w-10 fill-white" /> : <Pause className="h-10 w-10 fill-white" />}
          </div>
        </div>
      )}

      {error && (
        <Zone className="absolute inset-0 grid place-items-center bg-black/85 p-6 text-center">
          <div className="max-w-md animate-fadeUp">
            <AlertTriangle className="mx-auto h-12 w-12 text-amber-400" />
            <h2 className="mt-4 text-2xl font-bold">{t('playError')}</h2>
            <p className="mt-2 text-white/60">HEVC / MKV / AC3 — {t('openExternal')}</p>
            <div className="mt-6 flex flex-col gap-3">
              <Button autoFocus icon={<ExternalLink className="h-5 w-5" />} onPress={() => openExternal(file.url, pb.title)}>
                {t('openExternal')}
              </Button>
              <Button variant="glass" onPress={() => nav(-1)}>
                {t('back')}
              </Button>
            </div>
          </div>
        </Zone>
      )}

      {!error && (
        <div className={`pointer-events-none absolute inset-0 flex flex-col justify-between transition-opacity duration-300 ${ui || !playing || menu || speedMenu ? 'opacity-100 [&>*]:pointer-events-auto' : 'opacity-0'}`}>
          <Zone className="flex items-center gap-3 bg-gradient-to-b from-black/80 to-transparent p-4 md:p-8">
            <Button variant="ghost" icon={<ArrowLeft className="h-6 w-6" />} onPress={() => nav(-1)} className="px-3" />
            <div className="min-w-0">
              <div className="truncate text-lg font-bold md:text-2xl">{pb.title}</div>
              <div className="truncate text-sm text-white/60">{pb.label}</div>
            </div>
          </Zone>
          <Zone className="bg-gradient-to-t from-black/90 to-transparent p-4 pb-6 md:p-8">
            <SeekBar pos={pos} dur={dur} onSeek={(x) => v.current && (v.current.currentTime = x)} />
            <div className="mt-3 flex items-center gap-2">
              <Button variant="ghost" className="px-3" icon={<RotateCcw className="h-6 w-6" />} onPress={() => v.current && (v.current.currentTime -= 10)} />
              <Button
                autoFocus
                variant="primary"
                className="h-14 w-14 rounded-full p-0"
                icon={playing ? <Pause className="h-7 w-7 fill-current" /> : <Play className="h-7 w-7 fill-current" />}
                onPress={() => (v.current?.paused ? v.current.play() : v.current?.pause())}
              />
              <Button variant="ghost" className="px-3" icon={<RotateCw className="h-6 w-6" />} onPress={() => v.current && (v.current.currentTime += 10)} />
              <span className="ml-2 text-sm tabular-nums text-white/80">
                {fmt(pos)} / {fmt(dur)}
              </span>
              <div className="ml-auto flex gap-2">
                <div className="relative">
                  <Button variant="glass" onPress={() => setSpeedMenu((x) => !x)} className="min-w-[3.5rem] text-sm font-bold tabular-nums">
                    {speed}×
                  </Button>
                  {speedMenu && (
                    <Zone trapVertical className="absolute bottom-14 left-1/2 z-20 flex -translate-x-1/2 flex-col gap-1 rounded-2xl bg-neutral-900/95 p-2 shadow-2xl backdrop-blur animate-popIn">
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => (
                        <Button key={x} variant={x === speed ? 'primary' : 'ghost'} className="justify-center px-5 text-sm tabular-nums" onPress={() => (setSpeed(x), setSpeedMenu(false))}>
                          {x}×
                        </Button>
                      ))}
                    </Zone>
                  )}
                </div>
                <Button focusKey="TRACKS_BTN" variant="glass" icon={<Captions className="h-5 w-5" />} onPress={() => setMenu((m) => !m)} className="text-sm">
                  <span className="hidden md:inline">{t('subAudio')}</span>
                </Button>
                {next && <Button variant="glass" icon={<Shuffle className="h-4 w-4" />} onPress={failover} className="hidden text-sm sm:inline-flex">{t('tryNext')}</Button>}
                <Button variant="glass" icon={<ExternalLink className="h-4 w-4" />} onPress={() => openExternal(file.url, pb.title)} className="text-sm">
                  <span className="hidden sm:inline">VLC / MX</span>
                </Button>
                {/* a TV app already fills the screen; the browser's full-screen mode doesn't work there */}
                {!isTV() && <Button variant="glass" className="px-3" icon={full ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />} onPress={toggleFull} />}
              </div>
            </div>
          </Zone>
          {menu && <TracksMenu tracks={tracks} onClose={() => (setMenu(false), setTimeout(() => setFocus('TRACKS_BTN'), 0))} />}
        </div>
      )}
    </div>
  );
}
