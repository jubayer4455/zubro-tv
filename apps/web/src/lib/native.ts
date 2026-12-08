/** Native extras: voice search, external player, Android back button. All optional. */
import { registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { isAndroid, platform } from './platform';
import { settings } from './settings';

// ── Voice search (YouTube-style mic; also the TV remote's mic on Android TV) ──
type SR = { lang: string; interimResults: boolean; maxAlternatives: number; onresult: (e: any) => void; onerror: () => void; onend: () => void; start(): void; stop(): void };

export function voiceSupported(): boolean {
  if (isAndroid()) return true;
  // Samsung / LG TV browsers have the object but no speech engine behind it: the mic button would do nothing
  const p = platform();
  if (p === 'tizen' || p === 'webos') return false;
  return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export const VOICE_LANGS = [
  { code: 'bn-BD', label: 'বাংলা' },
  { code: 'en-US', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी' },
] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number]['code'];

export function voiceLang(): VoiceLang {
  const saved = localStorage.getItem('janala:voice') as VoiceLang | null;
  return saved ?? (settings.get().lang === 'en' ? 'en-US' : 'bn-BD');
}
export function setVoiceLang(l: VoiceLang) {
  localStorage.setItem('janala:voice', l);
}

/** Listen once in the chosen language (Bangla, English or Hindi); resolves with what was said. */
export async function listen(onPartial?: (s: string) => void, lang: VoiceLang = voiceLang()): Promise<string> {
  if (isAndroid()) {
    const perm = await SpeechRecognition.checkPermissions();
    if (perm.speechRecognition !== 'granted') await SpeechRecognition.requestPermissions();
    const r = await SpeechRecognition.start({ language: lang, maxResults: 3, popup: true, partialResults: false });
    return r.matches?.[0] ?? '';
  }
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Ctor) throw new Error('Voice not supported');
  return new Promise((resolve, reject) => {
    const rec: SR = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let final = '';
    rec.onresult = (e: any) => {
      const txt = Array.from(e.results as ArrayLike<any>).map((r: any) => r[0].transcript).join(' ');
      final = txt;
      onPartial?.(txt);
    };
    rec.onerror = () => reject(new Error('voice error'));
    rec.onend = () => resolve(final);
    rec.start();
  });
}

// ── External player (VLC / MX Player / the TV's own player) ─────────────────
interface ExternalPlayerPlugin {
  open(o: { url: string; title?: string }): Promise<void>;
}
const ExternalPlayer = registerPlugin<ExternalPlayerPlugin>('ExternalPlayer');

interface NativePlayerPlugin {
  play(o: { url: string; title?: string; startSec?: number; engine?: 'vlc' | 'exo'; subs?: { url: string; label: string }[]; hasNext?: boolean; lang?: string }): Promise<{ position: number; duration: number; reason: string }>;
}
const NativePlayer = registerPlugin<NativePlayerPlugin>('NativePlayer');

/** Android: play in Janala's built-in ExoPlayer (all codecs, audio & subtitle tracks). null = not available. */
export async function playNative(o: { url: string; title?: string; startSec?: number; engine?: 'vlc' | 'exo'; subs?: { url: string; label: string }[]; hasNext?: boolean; lang?: string }) {
  if (!isAndroid() || settings.get().nativePlayer === false) return null;
  try {
    return await NativePlayer.play(o);
  } catch {
    return null;
  }
}

export async function openExternal(url: string, title?: string): Promise<boolean> {
  if (isAndroid()) {
    try {
      await ExternalPlayer.open({ url, title });
      return true;
    } catch {
      /* plugin missing → fall through */
    }
  }
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    /* ignore */
  }
  window.open(url, '_blank');
  return false;
}

// ── Back button (Android hardware back, TV remotes) ─────────────────────────
const backInterceptors: (() => boolean)[] = [];

/** Push a temporary top-priority Back handler (e.g. close TV Live overlay before leaving page). Return true if consumed. */
export function pushBackHandler(fn: () => boolean): () => void {
  backInterceptors.push(fn);
  return () => {
    const idx = backInterceptors.lastIndexOf(fn);
    if (idx >= 0) backInterceptors.splice(idx, 1);
  };
}

/** Registers ONE back handler (Android back, TV remote RETURN/BACK, Esc). Returns an unsubscribe. */
export function onBack(handler: () => void): () => void {
  let last = 0;
  const fire = () => {
    // one press = one step back, even if the platform reports it twice
    const now = Date.now();
    if (now - last < 280) return;
    last = now;
    for (let i = backInterceptors.length - 1; i >= 0; i--) {
      try {
        if (backInterceptors[i]()) return;
      } catch {
        /* ignore */
      }
    }
    handler();
  };
  const sub = isAndroid() ? App.addListener('backButton', fire) : null;
  const onKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
    // 10009 = Samsung Tizen RETURN, 461 = LG webOS BACK
    if (e.keyCode === 10009 || e.keyCode === 461 || e.key === 'GoBack' || e.key === 'BrowserBack' || (e.key === 'Escape' && !typing) || (e.key === 'Backspace' && !typing)) {
      e.preventDefault();
      fire();
    }
  };
  window.addEventListener('keydown', onKey);
  return () => {
    window.removeEventListener('keydown', onKey);
    sub?.then((h) => h.remove());
  };
}

export function exitApp() {
  if (isAndroid()) App.exitApp();
  else if ((window as any).tizen) (window as any).tizen.application.getCurrentApplication().exit();
  else if ((window as any).webOS) (window as any).webOS.platformBack?.();
}

/** Open a web page outside the app (Android: system browser; PC/TV: new tab). */
export function openUrl(url: string) {
  try {
    window.open(url, '_blank', 'noopener');
  } catch {
    location.href = url;
  }
}
