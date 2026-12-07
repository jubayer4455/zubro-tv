// must stay first: old TV engines (Chrome < 66, e.g. 2019 Samsung) have no AbortController, so every
// server check and timeout would fail. This adds it and makes fetch() honour it.
import 'abortcontroller-polyfill/dist/polyfill-patch-fetch';
import '@fontsource-variable/inter';
import '@fontsource/hind-siliguri/400.css';
import '@fontsource/hind-siliguri/600.css';
import './styles.css';
import { init as initSpatial } from '@noriginmedia/norigin-spatial-navigation';
import { netPolicy } from '@janala/core';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { isOldEngine, isTV } from './lib/platform';
import { settings } from './lib/settings';
import { sayHello } from './lib/directory';

// developers only: lets the app reach mock servers on 127.0.0.1 (localStorage janala:dev = 1)
try {
  if (import.meta.env.DEV || localStorage.getItem('janala:dev') === '1') netPolicy.allowLoopback = true;
} catch {
  /* no storage */
}

initSpatial({ debug: false, visualDebug: false, shouldFocusDOMNode: true, useGetBoundingClientRect: true });
if (isTV()) document.documentElement.classList.add('tv');
if (isOldEngine() || settings.get().turboMode) document.documentElement.classList.add('lite');
// Samsung (Tizen): the remote's play/pause/stop/⏩/⏪ and CH+/CH− keys reach the app only after registering them
try {
  const input = (window.tizen as { tvinputdevice?: { registerKey(k: string): void } } | undefined)?.tvinputdevice;
  if (input)
    for (const k of ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind', 'ChannelUp', 'ChannelDown'])
      try {
        input.registerKey(k);
      } catch {
        /* this TV has no such key */
      }
} catch {
  /* not a Samsung TV */
}
// old TV engines (Chrome < 84) ignore `gap` inside flex rows → postcss.config.js adds margins under this class
(function flexGap() {
  const d = document.createElement('div');
  d.style.cssText = 'display:flex;flex-direction:column;gap:1px;position:absolute;visibility:hidden';
  d.appendChild(document.createElement('div'));
  d.appendChild(document.createElement('div'));
  document.body.appendChild(d);
  if (d.scrollHeight !== 1) document.documentElement.classList.add('no-flexgap');
  d.remove();
})();

// 1 rem grows with the screen: a 4K TV looks like a 1080p one, just sharper.
function setScale() {
  const w = window.innerWidth;
  const s = w >= 1600 ? Math.min(2.6, w / 1600) : isTV() ? 1.15 : 1;
  document.documentElement.style.setProperty('--ui-scale', s.toFixed(3));
}
setScale();
window.addEventListener('resize', setScale);

createRoot(document.getElementById('root')!).render(<App />);

// anonymous daily-active count (one random id, once a day)
setTimeout(sayHello, 8000);
