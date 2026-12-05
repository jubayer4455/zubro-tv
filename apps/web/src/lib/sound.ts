/**
 * Janala's signature intro sound ("cinematic"): a whoosh as the shutters open,
 * a warm pad, a deep boom and a light sparkle as the play button appears.
 * Original audio made by scripts/make-intro-sounds.py — no third-party samples.
 * The file is ~40 KB, decoded once and played through Web Audio so the
 * same tap-to-unlock rules apply on every platform.
 */
import { settings } from './settings';

let ctx: AudioContext | null = null;
let buffer: Promise<AudioBuffer | null> | null = null;

function audio(): AudioContext | null {
  try {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx ??= new C();
    return ctx;
  } catch {
    return null;
  }
}

function load(a: AudioContext): Promise<AudioBuffer | null> {
  buffer ??= fetch(`${import.meta.env.BASE_URL}intro.mp3`)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
    .then(
      (data) =>
        new Promise<AudioBuffer>((ok, fail) => {
          // callback form also works on older Safari / TV webviews
          const p = a.decodeAudioData(data, ok, fail);
          if (p && typeof p.then === 'function') p.then(ok, fail);
        }),
    )
    .catch(() => {
      buffer = null; // allow a retry next time
      return null;
    });
  return buffer;
}

/** Plays the intro. Safe to call anywhere: silently does nothing if sound is off or blocked. */
export function playIntroSound(delay = 0) {
  if (!settings.get().introSound) return;
  const a = audio();
  if (!a) return;
  const start = performance.now();
  Promise.all([load(a), a.state === 'suspended' ? a.resume().catch(() => {}) : null]).then(([buf]) => {
    if (!buf || a.state !== 'running') return;
    // keep in sync with the logo even if decoding took a moment; skip if far too late
    const late = (performance.now() - start) / 1000 - delay;
    if (late > 0.6) return;
    const src = a.createBufferSource();
    src.buffer = buf;
    const g = a.createGain();
    g.gain.value = 0.85;
    src.connect(g).connect(a.destination);
    if (late > 0) src.start(a.currentTime, late);
    else src.start(a.currentTime - late);
  });
}

/** Browsers only allow sound after a tap/click: call this from the first interaction. */
export function unlockAudio() {
  const a = audio();
  if (!a) return;
  if (a.state === 'suspended') a.resume().catch(() => {});
  load(a);
}
