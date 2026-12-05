import { useEffect } from 'react';
import { playIntroSound } from '../lib/sound';

/**
 * ZUBRO TV animated cinema emblem: glowing screen frame, bold Z mark,
 * live indicator pulse, and play emblem.
 */
export function AnimatedLogo({ size = 160, play = true }: { size?: number; play?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="ZUBRO TV" className={play ? 'jl-anim' : ''}>
      <defs>
        <linearGradient id="zb-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#091521" />
          <stop offset="1" stopColor="#07070c" />
        </linearGradient>
        <linearGradient id="zb-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22c55e" />
          <stop offset=".5" stopColor="#06b6d4" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
        <radialGradient id="zb-glow" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#22c55e" stopOpacity=".45" />
          <stop offset="1" stopColor="#06b6d4" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="jl-glow" cx="256" cy="256" r="230" fill="url(#zb-glow)" />
      <rect x="44" y="44" width="424" height="424" rx="96" fill="url(#zb-bg)" stroke="url(#zb-grad)" strokeWidth="16" />
      <path className="jl-sun" d="M136 154h240v46L216 312h160v46H136v-46l160-112H136z" fill="url(#zb-grad)" />
      <polygon className="jl-play" points="338,232 388,256 338,280" fill="#ffffff" />
      <circle cx="382" cy="132" r="15" fill="#f43f5e" />
    </svg>
  );
}

export function Splash({ leaving }: { leaving?: boolean }) {
  useEffect(() => {
    playIntroSound();
  }, []);
  return (
    <div className={`fixed inset-0 z-[100] grid place-items-center bg-ink-950 transition-opacity duration-500 ${leaving ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
      <div className="flex flex-col items-center gap-6">
        <AnimatedLogo size={176} />
        <div className="jl-word text-center">
          <div className="font-bn text-5xl font-semibold leading-none">জুব্রো টিভি</div>
          <div className="mt-2 text-xs font-semibold tracking-[.5em] text-amber-400">ZUBRO TV</div>
        </div>
      </div>
    </div>
  );
}
