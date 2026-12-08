import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { Splash } from './components/AnimatedLogo';
import { BottomNav, SideNav } from './components/Nav';
import { Spinner } from './components/ui';
import { init } from './lib/engine';
import { initUpdater } from './lib/updater';
import { exitApp, onBack } from './lib/native';
import { isOldEngine, isTV } from './lib/platform';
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
  const s = useSyncExternalStore(settings.subscribe, settings.get);

  // Fast crisp startup splash: 180ms in Turbo/Lite mode, 550ms normal (no artificial 1.4s delay!)
  const [splash, setSplash] = useState<'on' | 'leaving' | 'off'>('on');
  const [minTime, setMinTime] = useState(false);
  useEffect(() => {
    const wait = s.turboMode || isOldEngine() ? 180 : 550;
    const t = setTimeout(() => setMinTime(true), wait);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (ready && minTime && splash === 'on') {
      if (s.turboMode || isOldEngine()) {
        setSplash('off');
      } else {
        setSplash('leaving');
        setTimeout(() => setSplash('off'), 320);
      }
    }
  }, [ready, minTime, splash, s.turboMode]);

  const onboarded = s.onboarded;
  const fullscreen = loc.pathname.startsWith('/play') || (isTV() && loc.pathname.startsWith('/live'));

  const navRef = useRef(nav);
  navRef.current = nav;
  useEffect(() => {
    init();
    initUpdater();
    return onBack(() => {
      const inMenu = !!(document.activeElement as HTMLElement | null)?.closest?.('nav');
      const fullScreen = /^#\/(play|live|title)/.test(location.hash);
      if (isTV() && !inMenu && !fullScreen) return setFocus('NAV');
      if (location.hash === '#/' || location.hash === '') exitApp();
      else navRef.current(-1);
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = s.lang;
    document.documentElement.classList.toggle('lite', !!(s.turboMode || isOldEngine()));
  }, [s.lang, s.turboMode]);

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
      {toast && (
        <div
          key={toast.id}
          className={`fixed left-1/2 top-5 z-50 max-w-[90vw] -translate-x-1/2 animate-toastIn rounded-2xl px-5 py-3 text-sm font-semibold shadow-2xl backdrop-blur-xl ${
            toast.kind === 'err' ? 'bg-red-600/90 text-white' : 'bg-white/95 text-black'
          }`}
        >
          {toast.text}
        </div>
      )}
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
