/** Where are we running? Decides how we fetch BDIX servers and play video. */
declare global {
  interface Window {
    __BDIX_HUB__?: boolean;
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    tizen?: unknown;
    webOS?: unknown;
    PalmSystem?: unknown;
  }
}

export type Platform = 'android' | 'hub' | 'tizen' | 'webos' | 'web';

export function platform(): Platform {
  if (window.Capacitor?.isNativePlatform?.()) return 'android';
  if (window.tizen) return 'tizen';
  if (window.webOS || window.PalmSystem) return 'webos';
  if (window.__BDIX_HUB__ || import.meta.env.DEV) return 'hub';
  return 'web';
}

/** TV = remote control, no touch, 10-foot UI. */
export function isTV(): boolean {
  const p = platform();
  if (p === 'tizen' || p === 'webos') return true;
  const ua = navigator.userAgent;
  if (/Android TV|AFT|BRAVIA|SMART-TV|SmartTV|Tizen|Web0S|webOS|GoogleTV|HbbTV|NetCast|Viera|MiTV|leanback/i.test(ua) || new URLSearchParams(location.search).has('tv')) return true;
  // Android TV boxes / sticks often report a plain phone user agent: an Android device with no
  // touchscreen at all is a TV (remote control), so it gets the TV layout and remote navigation
  return /Android/i.test(ua) && navigator.maxTouchPoints === 0 && !matchMedia('(any-pointer: fine)').matches;
}

export const isAndroid = () => platform() === 'android';

/**
 * Old, slow browser engine (2019-2020 smart TVs: Chrome < 88). The UI switches to a lighter mode there:
 * no background trailers, blur or decorative animations. Checked once, before any polyfill can hide it.
 */
const OLD_ENGINE = (() => {
  try {
    if (!(window.CSS && CSS.supports && CSS.supports('aspect-ratio', '1 / 1'))) return true;
    // TV boxes (≤ 4 GB RAM, weak chips) get the lighter mode too, so menus stay quick with the remote
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return !!mem && mem <= 4 && /Android/i.test(navigator.userAgent) && navigator.maxTouchPoints === 0;
  } catch {
    return true;
  }
})();
export const isOldEngine = () => OLD_ENGINE;
