import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Splash } from './components/AnimatedLogo';
import { BottomNav, SideNav } from './components/Nav';
import { Spinner } from './components/ui';
import { init } from './lib/engine';
import { initUpdater } from './lib/updater';
import { t, useLang } from './lib/i18n';
import { openUrl } from './lib/native';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { exitApp, onBack } from './lib/native';
import { isTV } from './lib/platform';
import { settings } from './lib/settings';
import { useStore } from './lib/store';
import { Home } from './pages/Home';
import { Onboarding } from './pages/Onboarding';
const Browse = lazy(() => import('./pages/Browse').then((m) => ({ default: m.Browse })));
const TitlePage = lazy(() => import('./pages/Title').then((m) => ({ default: m.TitlePage })));
const Search = lazy(() => import('./pages/Search').then((m) => ({ default: m.Search })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const Servers = lazy(() => import('./pages/Servers').then((m) => ({ default: m.Servers })));
const Live = lazy(() => import('./pages/Live').then((m) => ({ default: m.Live })));
const Player = lazy(() => import('./pages/Player').then((m) => ({ default: m.Player })));

function Shell() {
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useStore((s) => s.toast);
  const ready = useStore((s) => s.ready);
  // splash: shutters open while the library loads (at least ~1.4 s so the animation finishes)
  const [splash, setSplash] = useState<'on' | 'leaving' | 'off'>('on');
  const [minTime, setMinTime] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMinTime(true), 1400);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (ready && minTime && splash === 'on') {
      setSplash('leaving');
      setTimeout(() => setSplash('off'), 500);
    }
  }, [ready, minTime, splash]);
  const onboarded = useSyncExternalStore(settings.subscribe, () => settings.get().onboarded);
  const fullscreen = loc.pathname.startsWith('/play');

  const navRef = useRef(nav);
  navRef.current = nav;
  useEffect(() => {
    init();
    initUpdater();
    // registered once for the app's lifetime (re-registering on every page made Back jump several pages)
    return onBack(() => {
      // TV: RETURN first brings the remote to the side menu (on any normal page); from the menu it goes back.
      // Full-screen screens (player, live TV) still just go back.
      const inMenu = !!(document.activeElement as HTMLElement | null)?.closest?.('nav');
      // player, live TV and a movie's page: RETURN goes straight back (to the list / category you came from)
      const fullScreen = /^#\/(play|live|title)/.test(location.hash);
      if (isTV() && !inMenu && !fullScreen) return setFocus('NAV');
      if (location.hash === '#/' || location.hash === '') exitApp();
      else navRef.current(-1);
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = settings.get().lang;
  });

  const splashEl = splash !== 'off' ? <Splash leaving={splash === 'leaving'} /> : null;
  if (!onboarded)
    return (
      <>
        <Onboarding />
        {splashEl}
      </>
    );

  return (
    <div className="min-h-screen">
      {splashEl}
      {!fullscreen && <SideNav />}
      <main className={fullscreen ? '' : 'pb-20 md:pb-0 md:pl-[4.75rem]'}>
        <Suspense
          fallback={
            <div className="grid min-h-[60vh] place-items-center">
              <Spinner className="h-8 w-8" />
            </div>
          }
        >
        <div key={loc.pathname} className="animate-pageIn">
        <Routes location={loc}>
          <Route path="/" element={<Home />} />
          <Route path="/browse/:id" element={<Browse />} />
          <Route path="/title/:key" element={<TitlePage />} />
          <Route path="/play" element={<Player />} />
          <Route path="/live" element={<Live />} />
          <Route path="/search" element={<Search />} />
          <Route path="/servers" element={<Servers />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
        </div>
        </Suspense>
      </main>
      {!fullscreen && <BottomNav />}
      {!fullscreen && <UpdateBar />}
      {toast && (
        <div
          key={toast.id}
          className={`fixed left-1/2 top-5 z-50 max-w-[90vw] animate-toastIn rounded-2xl px-5 py-3 text-sm font-semibold shadow-2xl backdrop-blur-xl ${
            toast.kind === 'err' ? 'bg-red-600/90' : 'bg-white/95 text-black'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

/** "A new Janala is ready" — reload (PC) or download a new APK / exe when the installed one is too old. */
function UpdateBar() {
  useLang();
  const ui = useStore((s) => s.uiUpdateReady);
  const nat = useStore((s) => s.nativeUpdate);
  const [hidden, setHidden] = useState(false);
  if (hidden || (!ui && !nat)) return null;
  return (
    <div className="fixed bottom-24 left-1/2 z-40 flex w-[min(34rem,92vw)] -translate-x-1/2 animate-toastIn items-center gap-3 rounded-2xl bg-bd-green px-4 py-3 text-sm font-semibold text-black shadow-2xl md:bottom-6">
      <span className="flex-1">{nat ? t('newAppVersion') : t('updateReady')}</span>
      <button className="rounded-xl bg-black px-3 py-2 text-white" onClick={() => (nat ? openUrl(nat.url) : location.reload())}>
        {nat ? t('download') : t('reloadNow')}
      </button>
      <button className="px-2 text-black/60" aria-label="close" onClick={() => setHidden(true)}>
        ✕
      </button>
    </div>
  );
}

export function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
