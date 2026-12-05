/**
 * MX-Player-style gestures over the video.
 *  touch: drag sideways = seek (preview while dragging) · drag up/down on the right = volume,
 *         on the left = brightness · double-tap right/left = ±10 s (keeps adding) · tap = controls / play-pause
 *  mouse: click = play/pause · double-click = fullscreen
 */
import { ChevronsLeft, ChevronsRight, Sun, Volume2 } from 'lucide-react';
import { useRef, useState, type RefObject } from 'react';

const fmt = (s: number) => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

type Hud =
  | { kind: 'seek'; to: number; delta: number }
  | { kind: 'volume'; value: number }
  | { kind: 'bright'; value: number }
  | { kind: 'skip'; side: 'left' | 'right'; secs: number };

interface Props {
  video: RefObject<HTMLVideoElement>;
  uiVisible: boolean;
  onShowUi: () => void;
  onToggleFull: () => void;
  onBrightness: (v: number) => void;
  brightness: number;
  disabled?: boolean;
}

export function GestureLayer({ video, uiVisible, onShowUi, onToggleFull, onBrightness, brightness, disabled }: Props) {
  const [hud, setHud] = useState<Hud | null>(null);
  const hudTimer = useRef<number>();
  const tapTimer = useRef<number>();
  const clickTimer = useRef<number>();
  const g = useRef<{ x: number; y: number; t: number; mode: 'none' | 'seek' | 'volume' | 'bright'; start: number; startVal: number; w: number; h: number; id: number } | null>(null);
  const lastTap = useRef<{ t: number; side: 'left' | 'right' | 'mid'; secs: number }>({ t: 0, side: 'mid', secs: 0 });

  const show = (h: Hud, keep = 700) => {
    setHud(h);
    clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => setHud(null), keep);
  };
  const togglePlay = () => {
    const el = video.current;
    if (el) el.paused ? el.play() : el.pause();
  };

  return (
    <div
      className="absolute inset-0 [touch-action:none]"
      onPointerDown={(e) => {
        if (disabled || e.pointerType === 'mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        const el = video.current;
        g.current = { x: e.clientX, y: e.clientY, t: Date.now(), mode: 'none', start: el?.currentTime ?? 0, startVal: 0, w: r.width, h: r.height, id: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const s = g.current;
        const el = video.current;
        if (!s || !el || e.pointerId !== s.id) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (s.mode === 'none') {
          if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
          if (Math.abs(dx) > Math.abs(dy)) s.mode = 'seek';
          else if (s.x > s.w / 2) (s.mode = 'volume'), (s.startVal = el.muted ? 0 : el.volume);
          else (s.mode = 'bright'), (s.startVal = brightness);
        }
        if (s.mode === 'seek' && el.duration) {
          // full width ≈ 3 minutes, faster for long swipes (fine control near the start)
          const frac = dx / s.w;
          const delta = Math.sign(frac) * (Math.abs(frac) < 0.5 ? Math.abs(frac) * 180 : 90 + (Math.abs(frac) - 0.5) * 900);
          const to = Math.min(Math.max(0, s.start + delta), el.duration - 1);
          show({ kind: 'seek', to, delta: to - s.start }, 100000);
        } else if (s.mode === 'volume') {
          const value = Math.min(1, Math.max(0, s.startVal - (dy / s.h) * 1.4));
          el.muted = value === 0;
          el.volume = value;
          show({ kind: 'volume', value }, 100000);
        } else if (s.mode === 'bright') {
          const value = Math.min(1.5, Math.max(0.25, s.startVal - (dy / s.h) * 1.4));
          onBrightness(value);
          show({ kind: 'bright', value }, 100000);
        }
      }}
      onPointerUp={(e) => {
        const s = g.current;
        g.current = null;
        const el = video.current;
        if (!s || !el || e.pointerId !== s.id) return;
        if (s.mode === 'seek' && hud?.kind === 'seek') {
          el.currentTime = hud.to;
          show(hud, 500);
          onShowUi();
          return;
        }
        if (s.mode !== 'none') {
          clearTimeout(hudTimer.current);
          hudTimer.current = window.setTimeout(() => setHud(null), 500);
          return;
        }
        // a tap: double-tap on the sides skips, otherwise controls / play-pause
        const side = s.x < s.w * 0.35 ? 'left' : s.x > s.w * 0.65 ? 'right' : 'mid';
        const now = Date.now();
        const prev = lastTap.current;
        if (side !== 'mid' && now - prev.t < 300 && prev.side === side) {
          clearTimeout(tapTimer.current);
          const secs = prev.secs + 10;
          el.currentTime = Math.min(Math.max(0, el.currentTime + (side === 'right' ? 10 : -10)), (el.duration || 1e9) - 1);
          lastTap.current = { t: now, side, secs };
          show({ kind: 'skip', side, secs }, 650);
          return;
        }
        lastTap.current = { t: now, side, secs: 0 };
        clearTimeout(tapTimer.current);
        tapTimer.current = window.setTimeout(() => {
          if (!uiVisible && !el.paused) onShowUi();
          else {
            togglePlay();
            onShowUi();
          }
        }, side === 'mid' ? 0 : 260);
      }}
      onPointerCancel={() => (g.current = null)}
      onClick={(e) => {
        e.stopPropagation();
        if (disabled || (e.nativeEvent as PointerEvent).pointerType !== 'mouse') return;
        clearTimeout(clickTimer.current);
        clickTimer.current = window.setTimeout(() => {
          togglePlay();
          onShowUi();
        }, 220);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        clearTimeout(clickTimer.current);
        onToggleFull();
      }}
    >
      {hud && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          {hud.kind === 'seek' && (
            <div className="rounded-2xl bg-black/60 px-6 py-4 text-center backdrop-blur">
              <div className="text-3xl font-black tabular-nums">{fmt(hud.to)}</div>
              <div className="mt-1 text-sm font-semibold text-white/70 tabular-nums">
                {hud.delta >= 0 ? '+' : '−'}
                {fmt(Math.abs(hud.delta))}
              </div>
            </div>
          )}
          {(hud.kind === 'volume' || hud.kind === 'bright') && (
            <div className="flex items-center gap-3 rounded-2xl bg-black/60 px-5 py-3 backdrop-blur">
              {hud.kind === 'volume' ? <Volume2 className="h-6 w-6" /> : <Sun className="h-6 w-6" />}
              <div className="h-2 w-40 overflow-hidden rounded-full bg-white/20">
                <div className="h-full rounded-full bg-white" style={{ width: `${hud.kind === 'volume' ? hud.value * 100 : ((hud.value - 0.25) / 1.25) * 100}%` }} />
              </div>
              <span className="w-10 text-right text-sm font-bold tabular-nums">{Math.round(hud.kind === 'volume' ? hud.value * 100 : (hud.value / 1) * 100)}%</span>
            </div>
          )}
          {hud.kind === 'skip' && (
            <div className={`absolute top-1/2 -translate-y-1/2 ${hud.side === 'right' ? 'right-[12%]' : 'left-[12%]'} grid h-28 w-28 place-items-center rounded-full bg-white/15 backdrop-blur`} style={{ animation: 'popIn .25s ease-out both' }}>
              <div className="flex flex-col items-center text-sm font-bold">
                {hud.side === 'right' ? <ChevronsRight className="h-8 w-8" /> : <ChevronsLeft className="h-8 w-8" />}
                {hud.secs}s
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
