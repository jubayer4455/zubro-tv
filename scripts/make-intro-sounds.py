#!/usr/bin/env python3
"""
Janala's own intro sounds, generated from scratch (no samples, no licences needed).
Timing matches the logo animation: shutters open at ~0.15 s, play button pops at ~1.0 s.

    python3 scripts/make-intro-sounds.py   ->  build/sounds/intro-{chime,ektara,cinematic}.wav
"""
import os, wave
import numpy as np

SR = 44100
DUR = 3.2
OUT = os.path.join(os.path.dirname(__file__), '..', 'build', 'sounds')
rng = np.random.default_rng(7)


def t_axis(n):
    return np.arange(n) / SR


def env(n, attack, decay):
    t = t_axis(n)
    return np.minimum(1, t / max(attack, 1e-4)) * np.exp(-t / decay)


def place(buf, sig, at):
    i = int(at * SR)
    j = min(len(buf), i + len(sig))
    buf[i:j] += sig[: j - i]


def whoosh(length=0.75, lo=300, hi=2800, vol=0.22):
    n = int(length * SR)
    noise = rng.standard_normal(n)
    # sweeping band-pass approximated with a moving resonant filter
    out = np.zeros(n)
    y1 = y2 = 0.0
    for k in range(n):
        f = lo * (hi / lo) ** (k / n)
        w = 2 * np.pi * f / SR
        r = 0.985
        a1, a2 = -2 * r * np.cos(w), r * r
        y = (1 - r) * noise[k] - a1 * y1 - a2 * y2
        y2, y1 = y1, y
        out[k] = y
    out /= np.max(np.abs(out)) + 1e-9
    shape = np.sin(np.pi * np.linspace(0, 1, n)) ** 1.6
    return out * shape * vol


def bell(freq, length=2.2, vol=0.25):
    n = int(length * SR)
    t = t_axis(n)
    s = np.zeros(n)
    for mult, amp, dec in [(1, 1, 1.0), (2, 0.35, 0.6), (3.01, 0.12, 0.35), (4.2, 0.05, 0.2), (0.5, 0.2, 1.2)]:
        s += amp * np.sin(2 * np.pi * freq * mult * t) * np.exp(-t / (length * dec * 0.45))
    return s * np.minimum(1, t / 0.01) * vol


def pluck(freq, length=2.0, vol=0.35, bright=0.996):
    """Karplus-Strong plucked string — the warm twang of a Bengali ektara / dotara."""
    n = int(length * SR)
    period = int(SR / freq)
    buf = rng.uniform(-1, 1, period)
    out = np.zeros(n)
    for k in range(n):
        v = buf[k % period]
        out[k] = v
        buf[k % period] = bright * 0.5 * (v + buf[(k + 1) % period])
    out *= np.exp(-t_axis(n) / (length * 0.5))
    return out / (np.max(np.abs(out)) + 1e-9) * vol


def pad(freqs, length=2.4, vol=0.12):
    n = int(length * SR)
    t = t_axis(n)
    s = sum(np.sin(2 * np.pi * f * t + np.sin(2 * np.pi * 0.3 * t)) for f in freqs)
    shape = np.minimum(1, t / 0.8) * np.exp(-np.maximum(0, t - 1.2) / 0.7)
    return s / len(freqs) * shape * vol


def boom(length=1.6, vol=0.35):
    n = int(length * SR)
    t = t_axis(n)
    f = 70 * np.exp(-t * 1.2) + 38
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / 0.5) * np.minimum(1, t / 0.01) * vol


def reverb(x, mix=0.25):
    out = x.copy()
    for d, g in [(0.031, 0.5), (0.047, 0.42), (0.071, 0.35), (0.113, 0.28), (0.173, 0.2), (0.251, 0.14)]:
        k = int(d * SR)
        out[k:] += g * x[:-k] * mix * 2
    return out


def finish(x):
    x = reverb(x)
    fade = int(0.35 * SR)
    x[-fade:] *= np.linspace(1, 0, fade)
    peak = np.max(np.abs(x)) + 1e-9
    return x / peak * 0.8


def chime():
    b = np.zeros(int(DUR * SR))
    place(b, whoosh(), 0.12)
    place(b, bell(523.25, vol=0.3), 0.95)          # C5
    place(b, bell(783.99, 2.4, vol=0.25), 1.13)    # G5
    place(b, bell(1046.5, 2.4, vol=0.07), 1.13)
    return finish(b)


def ektara():
    # a soft Bengali-folk flavoured phrase on a plucked string (Sa Ga Pa Sa')
    b = np.zeros(int(DUR * SR))
    place(b, whoosh(vol=0.14), 0.12)
    for at, f in [(0.62, 261.63), (0.78, 329.63), (0.94, 392.0)]:
        place(b, pluck(f, vol=0.28), at)
    place(b, pluck(523.25, 2.2, vol=0.42), 1.08)
    place(b, bell(1046.5, 2.0, vol=0.05), 1.08)
    place(b, pad([261.63, 392.0], vol=0.06), 0.9)
    return finish(b)


def cinematic():
    b = np.zeros(int(DUR * SR))
    place(b, whoosh(0.9, 200, 3500, vol=0.25), 0.05)
    place(b, pad([130.81, 196.0, 261.63, 329.63], 2.6, vol=0.16), 0.35)
    place(b, boom(vol=0.38), 0.98)
    place(b, bell(659.25, 2.2, vol=0.16), 1.0)     # E5 sparkle
    place(b, bell(987.77, 2.2, vol=0.06), 1.12)
    return finish(b)


def write(name, x):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f'intro-{name}.wav')
    data = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    print('wrote', path)


if __name__ == '__main__':
    write('chime', chime())
    write('ektara', ektara())
    write('cinematic', cinematic())
