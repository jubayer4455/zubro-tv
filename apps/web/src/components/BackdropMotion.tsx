/**
 * Netflix-style moving background: the backdrop image first, then — after a short pause — the
 * official trailer (YouTube, muted) or, when there's no trailer, a silent clip from the movie
 * itself straight from the BDIX server (fast, no internet data). 🔊 to hear it.
 */
import type { MediaFile, Title } from '@janala/core';
import { Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSyncExternalStore } from 'react';
import { isOldEngine, isTV } from '../lib/platform';
import { settings } from '../lib/settings';
import { Poster } from './TitleCard';

interface Props {
  title: Title;
  /** playable files, when already known (title page) — used if there's no trailer */
  files?: MediaFile[];
  /** wait this long before starting motion (ms) */
  delay?: number;
  /** stop moving (e.g. the hero is about to change) */
  paused?: boolean;
  className?: string;
  /** called when motion starts / ends (the hero waits while a trailer plays) */
  onPlaying?: (playing: boolean) => void;
  showMute?: boolean;
}

const playableClip = (f?: MediaFile) => !!f && f.format !== 'web' && f.format !== 'dash' && !/hevc|x265|h\.?265/i.test(f.name) && /\.(mp4|m4v|webm|mkv|m3u8)(\?|$)|\/index\.m3u8|master\.m3u8/i.test(f.url);

export function BackdropMotion({ title, files, delay = 2500, paused, className = '', onPlaying, showMute = true }: Props) {
  const s = useSyncExternalStore(settings.subscribe, settings.get);
  const m = title.meta;
  // a YouTube trailer behind the page is far too heavy for an old TV engine → backdrop picture only
  const enabled = s.bgTrailer && !s.turboMode && !paused && !isOldEngine() && typeof document !== 'undefined' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [ready, setReady] = useState(false); // delay passed
  const [shown, setShown] = useState(false); // motion visible (faded in)
  const [muted, setMuted] = useState(true);
  const [clipFailed, setClipFailed] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const vid = useRef<HTMLVideoElement>(null);

  const clip = !m?.trailer && !clipFailed ? files?.find(playableClip) : undefined;
  const mode: 'yt' | 'clip' | null = !enabled || !ready ? null : m?.trailer ? 'yt' : clip ? 'clip' : null;

  useEffect(() => {
    setReady(false);
    setShown(false);
    setMuted(true);
    setClipFailed(false);
    if (!enabled) return;
    const t = setTimeout(() => setReady(true), delay);
    return () => clearTimeout(t);
  }, [title.key, enabled, delay]);

  useEffect(() => {
    onPlaying?.(shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  // YouTube: reveal a bit after load (skips its black "loading" frames)
  const onFrameLoad = () => setTimeout(() => setShown(true), 1600);

  const ytCmd = (func: string) => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (mode === 'yt') ytCmd(next ? 'mute' : 'unMute');
    if (mode === 'clip' && vid.current) vid.current.muted = next;
  };

  const backdrop = m?.backdrop;
  const yt = m?.trailer
    ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(m.trailer)}?autoplay=1&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(m.trailer)}&modestbranding=1&playsinline=1&rel=0&iv_load_policy=3&disablekb=1&fs=0&enablejsapi=1&start=4&origin=${encodeURIComponent(location.origin)}`
    : '';

  return (
    <div className={`absolute inset-0 overflow-hidden [contain:paint] ${className}`}>
      {backdrop ? (
        <img src={backdrop} alt="" decoding="async" className={`absolute inset-0 h-full w-full ${s.turboMode ? '' : 'animate-kenburns'} object-cover transition-opacity duration-700 ${shown ? 'opacity-0' : 'opacity-100'}`} />
      ) : (
        <Poster title={title} className={`absolute inset-0 h-full w-full opacity-25 transition-opacity duration-1000 ${shown ? 'opacity-0' : ''}`} />
      )}

      {mode === 'yt' && (
        <div className={`pointer-events-none absolute inset-0 transition-opacity duration-1000 ${shown ? 'opacity-100' : 'opacity-0'}`}>
          {/* 16:9 "cover": always at least as wide and as tall as the box, cropped in the middle */}
          <iframe
            ref={frame}
            src={yt}
            title="trailer"
            allow="autoplay; encrypted-media"
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={onFrameLoad}
            tabIndex={-1}
            className="absolute left-1/2 top-1/2 h-[max(100%,56.25vw)] w-[max(100%,177.78vh)] -translate-x-1/2 -translate-y-1/2 scale-[1.18] border-0"
          />
        </div>
      )}

      {mode === 'clip' && clip && (
        <video
          ref={vid}
          src={clip.url}
          muted
          playsInline
          autoPlay
          preload="metadata"
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${shown ? 'opacity-100' : 'opacity-0'}`}
          onLoadedMetadata={(e) => {
            // a quiet moment from the first third of the film — not the ending
            const v = e.currentTarget;
            if (v.duration && isFinite(v.duration)) v.currentTime = Math.min(v.duration * 0.22, 1500);
          }}
          onPlaying={() => setTimeout(() => setShown(true), 400)}
          onTimeUpdate={(e) => {
            // ~45 s then back to the picture (doesn't eat the whole movie)
            const v = e.currentTarget;
            if (v.duration && v.currentTime > Math.min(v.duration * 0.22, 1500) + 45) {
              setShown(false);
              v.pause();
            }
          }}
          onError={() => setClipFailed(true)}
          onStalled={(e) => !e.currentTarget.currentTime && setClipFailed(true)}
        />
      )}

      {showMute && shown && mode && !isTV() && (
        <button
          onClick={toggleMute}
          aria-label={muted ? 'Sound on' : 'Sound off'}
          className="absolute bottom-[30%] right-5 z-10 grid h-11 w-11 animate-fadeIn place-items-center rounded-full border border-white/40 bg-black/30 text-white backdrop-blur transition hover:bg-white/20 md:right-12"
        >
          {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      )}
    </div>
  );
}
