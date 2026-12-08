import type Hls from 'hls.js';
import type React from 'react';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { httpClient } from '../lib/http';
import { isTV } from '../lib/platform';

export interface Track {
  id: string;
  label: string;
  on: boolean;
  lang?: string;
}
/** Audio + subtitle tracks from every source we can reach (HLS, the browser, .srt next to the file). */
export interface Tracks {
  audio: Track[];
  subs: Track[];
  setAudio(id: string): void;
  setSub(id: string): void; // 'off' to hide
  addSubFile(name: string, text: string): void;
}

export interface VideoProps {
  src: string;
  hls?: boolean;
  startAt?: number;
  autoPlay?: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** playback speed */
  rate?: number;
  /** timeout in ms if stream never starts */
  stallMs?: number;
  poster?: string;
  subs?: { url: string; label: string; lang?: string }[];
  /** subtitle languages to switch on automatically, in order (ISO 639-2). [] = keep off */
  autoSub?: string[];
  onError?: (why: string) => void;
  onTime?: (pos: number, dur: number) => void;
  onPlaying?: () => void;
  onState?: (playing: boolean) => void;
  onTracks?: (t: Tracks) => void;
  /** the browser refused to autoplay with sound, so the video started muted */
  onMuted?: () => void;
}

/** SRT / ASS → WebVTT, enough for normal dialogue subtitles. */
export function toVtt(text: string): string {
  const t = text.replace(/^\uFEFF/, '').replace(/\r/g, '');
  if (/^WEBVTT/.test(t.trimStart())) return t;
  if (/^\[Script Info\]/im.test(t)) {
    // ASS/SSA: Dialogue: 0,0:00:01.00,0:00:03.00,Style,,0,0,0,,Text
    const cues = t
      .split('\n')
      .filter((l) => l.startsWith('Dialogue:'))
      .map((l) => {
        const parts = l.slice(9).split(',');
        const ts = (x: string) => {
          const [h, m, s] = x.trim().split(':');
          return `${h.padStart(2, '0')}:${m}:${Number(s).toFixed(3).padStart(6, '0')}`;
        };
        const body = parts.slice(9).join(',').replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n');
        return `${ts(parts[1])} --> ${ts(parts[2])}\n${body}`;
      });
    return 'WEBVTT\n\n' + cues.join('\n\n');
  }
  return 'WEBVTT\n\n' + t.replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2');
}

const LANG_NAMES: Record<string, string> = { hin: 'हिन्दी', hi: 'हिन्दी', ben: 'বাংলা', bn: 'বাংলা', eng: 'English', en: 'English', tam: 'Tamil', tel: 'Telugu', mal: 'Malayalam', kan: 'Kannada', urd: 'Urdu', jpn: 'Japanese', kor: 'Korean', spa: 'Spanish' };
/** "SoundHandler" / "" labels from MP4 → the language name */
function niceAudio(label: string, lang: string, i: number) {
  const named = LANG_NAMES[(lang || '').toLowerCase()];
  if (label && !/^(soundhandler|sound media handler|audio|stereo|und|)$/i.test(label.trim())) return named && !label.includes(named) ? `${label} (${named})` : label;
  return named ?? `Audio ${i + 1}`;
}

type NativeAudio = { length: number; [i: number]: { label: string; language: string; enabled: boolean } };

let hlsImportPromise: Promise<typeof import('hls.js')> | null = null;
const loadHlsModule = () => (hlsImportPromise ??= import('hls.js'));
if (typeof window !== 'undefined') {
  setTimeout(() => void loadHlsModule().catch(() => {}), 1500);
}

/** <video> that plays files and HLS everywhere (hls.js where the browser can't). */
export const Video = forwardRef<HTMLVideoElement | null, VideoProps>(function Video(
  { src, hls, startAt, autoPlay = true, className, style, rate = 1, stallMs = 20000, poster, subs, autoSub, onError, onTime, onPlaying, onState, onTracks, onMuted },
  outer,
) {
  const ref = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const cb = useRef(onTracks);
  cb.current = onTracks;
  useImperativeHandle(outer, () => ref.current!, []);
  const added = useRef(new Set<string>());
  const autoDone = useRef(false);
  /** the ONE text track that may be visible (null = none). Enforced on every change. */
  const chosen = useRef<TextTrack | null>(null);
  const enforcing = useRef(false);
  const enforce = () => {
    const v = ref.current;
    if (!v || enforcing.current) return;
    enforcing.current = true;
    for (const t of Array.from(v.textTracks)) {
      if (t.kind !== 'subtitles' && t.kind !== 'captions') continue;
      const want = t === chosen.current ? 'showing' : 'disabled';
      if (t.mode !== want) t.mode = want;
    }
    enforcing.current = false;
  };
  const auto = useRef(autoSub);
  auto.current = autoSub;

  /** switch a subtitle on by itself once, following the viewer's language preference */
  const autoPick = () => {
    const v = ref.current;
    if (!v || autoDone.current) return;
    if (!auto.current?.length) return enforce();
    const tracks = Array.from(v.textTracks);
    for (const lang of auto.current) {
      const t = tracks.find((x) => x.language === lang);
      if (t) {
        chosen.current = t;
        // a better choice (earlier in the preference list) may still be loading — only lock in the first language
        if (lang === auto.current[0]) autoDone.current = true;
        break;
      }
    }
    enforce();
  };

  /** fetch .srt/.vtt (no CORS needed: goes through the app) and add it as a track */
  const loadSubs = (list: { url: string; label: string; lang?: string }[] | undefined) => {
    const v = ref.current;
    for (const s of list ?? []) {
      if (!v || added.current.has(s.url)) continue;
      added.current.add(s.url);
      httpClient()({ url: s.url, timeoutMs: 15000 })
        .then((r) => {
          if (ref.current !== v || r.status >= 400 || !r.text || !added.current.has(s.url)) return;
          const tr = document.createElement('track');
          tr.kind = 'subtitles';
          tr.label = s.label;
          if (s.lang) tr.srclang = s.lang;
          tr.src = URL.createObjectURL(new Blob([toVtt(r.text)], { type: 'text/vtt' }));
          v.appendChild(tr);
          setTimeout(() => {
            autoPick();
            publish();
          }, 50);
        })
        .catch(() => {});
    }
  };
  useEffect(() => loadSubs(subs), [subs, src]);
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate;
  }, [rate, src]);

  /** collect what's available right now and tell the player */
  const publish = () => {
    const v = ref.current;
    if (!v || !cb.current) return;
    const h = hlsRef.current;
    const audio: Track[] = [];
    if (h && h.audioTracks.length > 1) h.audioTracks.forEach((a, i) => audio.push({ id: 'h' + i, label: a.name || a.lang || `Audio ${i + 1}`, on: h.audioTrack === i }));
    const na = (v as unknown as { audioTracks?: NativeAudio }).audioTracks;
    if (!audio.length && na && na.length > 1)
      for (let i = 0; i < na.length; i++) audio.push({ id: 'n' + i, label: niceAudio(na[i].label, na[i].language, i), on: na[i].enabled });

    const subsList: Track[] = [];
    if (h) h.subtitleTracks.forEach((s, i) => subsList.push({ id: 'h' + i, label: s.name || s.lang || `Subtitle ${i + 1}`, on: h.subtitleTrack === i && h.subtitleDisplay }));
    Array.from(v.textTracks).forEach((tt, i) => {
      if ((tt.kind === 'subtitles' || tt.kind === 'captions') && !(h && tt.label && h.subtitleTracks.some((s) => s.name === tt.label)))
        subsList.push({ id: 't' + i, label: tt.label || tt.language || `Subtitle ${i + 1}`, on: tt.mode === 'showing', lang: tt.language || undefined });
    });
    cb.current({
      audio,
      subs: subsList,
      setAudio(id) {
        if (id[0] === 'h' && h) h.audioTrack = Number(id.slice(1));
        else if (na) for (let i = 0; i < na.length; i++) na[i].enabled = 'n' + i === id;
        setTimeout(publish, 50);
      },
      setSub(id) {
        if (h) {
          h.subtitleTrack = id[0] === 'h' ? Number(id.slice(1)) : -1;
          h.subtitleDisplay = id[0] === 'h';
        }
        chosen.current = id[0] === 't' ? v.textTracks[Number(id.slice(1))] ?? null : null;
        autoDone.current = true;
        enforce();
        setTimeout(publish, 50);
      },
      addSubFile(name, text) {
        const tr = document.createElement('track');
        tr.kind = 'subtitles';
        tr.label = name;
        tr.src = URL.createObjectURL(new Blob([toVtt(text)], { type: 'text/vtt' }));
        v.appendChild(tr);
        const idx = v.textTracks.length - 1;
        setTimeout(() => {
          chosen.current = v.textTracks[idx] ?? null;
          if (hlsRef.current) hlsRef.current.subtitleDisplay = false;
          autoDone.current = true;
          enforce();
          publish();
        }, 30);
      },
    });
  };

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    let h: Hls | null = null;
    let cancelled = false;
    let started = false;
    // a browser that blocks autoplay with sound (TV / phone browsers, a page opened without a click)
    // would leave the picture frozen and later report "off air" → start muted instead and say so
    const start = () =>
      v.play().catch((e: unknown) => {
        if (cancelled || (e as { name?: string })?.name !== 'NotAllowedError' || v.muted) return;
        v.muted = true;
        onMuted?.();
        v.play().catch(() => {});
      });
    const isHls = hls || /\.m3u8(\?|$)/i.test(src);
    if (isHls && !v.canPlayType('application/vnd.apple.mpegurl')) {
      loadHlsModule().then(({ default: HlsCtor }) => {
        if (cancelled) return;
        if (!HlsCtor.isSupported()) return onError?.('HLS not supported');
        const tvDevice = isTV();
        h = new HlsCtor(
          hls
            ? {
                // Fast Live TV channel zapping; keep MSE back-buffer lean on 2GB-RAM Smart TVs to prevent freezes
                enableWorker: true,
                startFragPrefetch: true,
                lowLatencyMode: false,
                maxBufferLength: tvDevice ? 10 : 16,
                maxMaxBufferLength: tvDevice ? 18 : 36,
                backBufferLength: tvDevice ? 4 : 12,
                manifestLoadingTimeOut: tvDevice ? 5500 : 7000,
                manifestLoadingMaxRetry: tvDevice ? 1 : 2,
                levelLoadingTimeOut: tvDevice ? 5500 : 7000,
                fragLoadingTimeOut: tvDevice ? 6500 : 9000,
                fragLoadingMaxRetry: tvDevice ? 2 : 3,
                renderTextTracksNatively: true,
              }
            : {
                // Generous VOD buffer + automatic fragment retries for zero-buffer Laptop/TV movies
                enableWorker: true,
                startFragPrefetch: true,
                lowLatencyMode: false,
                maxBufferLength: 60,
                maxMaxBufferLength: 120,
                backBufferLength: 30,
                manifestLoadingMaxRetry: 3,
                fragLoadingMaxRetry: 5,
                fragLoadingRetryDelay: 800,
                renderTextTracksNatively: true,
              },
        );
        hlsRef.current = h;
        h.loadSource(src);
        h.attachMedia(v);
        let netRetries = 0;
        h.on(HlsCtor.Events.ERROR, (_e, d) => {
          if (!d.fatal) return;
          if (d.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
            h?.recoverMediaError();
          } else if (d.type === HlsCtor.ErrorTypes.NETWORK_ERROR && netRetries < 2) {
            netRetries++;
            h?.startLoad();
          } else {
            onError?.(d.details);
          }
        });
        for (const ev of [HlsCtor.Events.MANIFEST_PARSED, HlsCtor.Events.AUDIO_TRACKS_UPDATED, HlsCtor.Events.SUBTITLE_TRACKS_UPDATED, HlsCtor.Events.AUDIO_TRACK_SWITCHED]) h.on(ev, publish);
        if (autoPlay) start();
      });
    } else {
      v.src = src;
    }

    const onMeta = () => {
      if (!started && startAt && startAt > 5 && v.duration && startAt < v.duration - 10) v.currentTime = startAt;
      started = true;
      publish();
    };
    const onErr = () => onError?.(v.error?.message || 'media error ' + (v.error?.code ?? ''));
    // a file that never starts (unsupported codec or offline live stream) → treat as error after stallMs
    const stall = window.setTimeout(() => {
      if (!v.currentTime && v.readyState < 2) onError?.('timeout');
    }, stallMs);
    // Smooth mid-playback stall recovery (nudge past tiny HTTP/TS buffer gaps without user seeing buffering)
    let nudgeTimer: number | undefined;
    const clearNudge = () => {
      if (nudgeTimer !== undefined) {
        clearTimeout(nudgeTimer);
        nudgeTimer = undefined;
      }
    };
    const onStallOrWait = () => {
      if (cancelled || v.paused || !v.currentTime) return;
      clearNudge();
      nudgeTimer = window.setTimeout(() => {
        if (cancelled || v.paused || v.readyState >= 3) return;
        for (let i = 0; i < v.buffered.length; i++) {
          const s = v.buffered.start(i);
          if (s > v.currentTime && s - v.currentTime < 2) {
            v.currentTime = s + 0.05;
            break;
          }
        }
        v.play().catch(() => {});
      }, 3000);
    };
    v.addEventListener('loadedmetadata', onMeta);
    v.addEventListener('error', onErr);
    v.addEventListener('waiting', onStallOrWait);
    v.addEventListener('stalled', onStallOrWait);
    v.addEventListener('playing', clearNudge);
    const onTT = () => {
      enforce();
      publish();
    };
    v.textTracks.addEventListener?.('addtrack', onTT);
    v.textTracks.addEventListener?.('change', enforce);
    const na = (v as unknown as { audioTracks?: EventTarget }).audioTracks;
    na?.addEventListener?.('addtrack', publish);
    if (autoPlay) start();
    return () => {
      cancelled = true;
      clearTimeout(stall);
      clearNudge();
      v.removeEventListener('loadedmetadata', onMeta);
      v.removeEventListener('error', onErr);
      v.removeEventListener('waiting', onStallOrWait);
      v.removeEventListener('stalled', onStallOrWait);
      v.removeEventListener('playing', clearNudge);
      v.textTracks.removeEventListener?.('addtrack', onTT);
      v.textTracks.removeEventListener?.('change', enforce);
      na?.removeEventListener?.('addtrack', publish);
      try {
        v.pause();
      } catch {}
      h?.destroy();
      hlsRef.current = null;
      v.querySelectorAll('track').forEach((t) => t.remove());
      added.current.clear();
      autoDone.current = false;
      chosen.current = null;
      v.removeAttribute('src');
      try {
        v.load();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  return (
    <video
      ref={ref}
      className={className}
      style={style}
      poster={poster}
      playsInline
      preload="auto"
      onTimeUpdate={(e) => onTime?.(e.currentTarget.currentTime, e.currentTarget.duration || 0)}
      onPlaying={(e) => ((e.currentTarget.playbackRate = rate), onPlaying?.(), onState?.(true))}
      onPause={() => onState?.(false)}
    />
  );
});
