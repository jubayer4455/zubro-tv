/** Small synchronous settings store (localStorage, safe on every TV). */
import { isOldEngine, isTV } from './platform';

export interface Settings {
  lang: 'bn' | 'en';
  shareServers: boolean;
  hubUrl: string;
  externalPlayer: boolean;
  onboarded: boolean;
  directoryUrl: string;
  introSound: boolean;
  /** Android: use the built-in ExoPlayer/VLC instead of the web player */
  nativePlayer: boolean;
  /** Android player engine: VLC plays almost everything; ExoPlayer is the lighter fallback */
  playerEngine: 'vlc' | 'exo';
  /** Home rows kept on top, in this order (e.g. ['animation', 'anime']) */
  pinRows: string[];
  /** subtitles: 'auto' (Bangla, else English), 'off', or a language code */
  subLang: string;
  /** play trailers / clips behind the hero and title pages */
  bgTrailer: boolean;
  /** Turbo Smooth Mode: eliminates heavy blurs, shadows & background animations for zero-lag performance */
  turboMode: boolean;
}

const DEFAULTS: Settings = {
  lang: 'en',
  shareServers: true,
  hubUrl: '',
  externalPlayer: false,
  onboarded: false,
  introSound: true,
  nativePlayer: true,
  playerEngine: 'vlc',
  pinRows: [],
  subLang: 'auto',
  bgTrailer: true,
  turboMode: typeof navigator !== 'undefined' ? isTV() || isOldEngine() : false,
  directoryUrl: (import.meta.env.VITE_DIRECTORY_URL as string) || 'https://zubrotv.vercel.app',
};

let cache: Settings | null = null;
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem('zubrotv:settings') || '{}') as Partial<Settings>;
    if (saved.directoryUrl && /workers\.dev|zubro-tv\.vercel\.app/i.test(saved.directoryUrl)) delete saved.directoryUrl;
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings = {
  get(): Settings {
    return (cache ??= load());
  },
  set(patch: Partial<Settings>) {
    cache = { ...settings.get(), ...patch };
    try {
      localStorage.setItem('zubrotv:settings', JSON.stringify(cache));
    } catch {
      /* private mode */
    }
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
