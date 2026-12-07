import { CheckCircle2, CircleDashed, Wifi } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { AnimatedLogo } from '../components/AnimatedLogo';
import { Logo } from '../components/Nav';
import { Button, Spinner, Zone } from '../components/ui';
import { t, useLang } from '../lib/i18n';
import { settings } from '../lib/settings';
import { playIntroSound, unlockAudio } from '../lib/sound';
import { useStore } from '../lib/store';

const LazyAddServerBox = lazy(() => import('./Servers').then((m) => ({ default: () => <m.AddServerBox compact /> })));
const LazyDiscoveryBar = lazy(() => import('./Servers').then((m) => ({ default: m.DiscoveryBar })));

export function Onboarding() {
  useLang();
  const [step, setStep] = useState(0);
  const allServers = useStore((s) => s.servers);
  const servers = allServers.filter((x) => x.enabled !== false);
  const isp = useStore((s) => s.isp);
  const ok = servers.filter((s) => s.reachable);
  const disc = useStore((s) => s.discovery);

  return (
    <div className="relative grid min-h-screen grid-cols-[minmax(0,1fr)] place-items-center overflow-x-hidden px-4 py-10 sm:px-5">
      <div className="pointer-events-none absolute -left-60 -top-60 h-[45rem] w-[45rem] bg-[radial-gradient(circle,rgba(0,168,107,.28),transparent_65%)]" />
      <div className="pointer-events-none absolute -bottom-60 -right-60 h-[45rem] w-[45rem] bg-[radial-gradient(circle,rgba(229,9,20,.25),transparent_65%)]" />
      <Zone className="relative w-full min-w-0 max-w-xl animate-fadeUp">
        {step === 0 ? <AnimatedLogo size={120} /> : <Logo />}
        {step === 0 ? (
          <>
            <h1 className="mt-10 text-4xl font-black leading-tight md:text-5xl">{t('welcome')}</h1>
            <p className="mt-4 text-lg text-white/70">{t('welcomeSub')}</p>
            <div className="mt-10 grid grid-cols-2 gap-3">
              <Button autoFocus className="py-5 text-xl" onPress={() => (unlockAudio(), playIntroSound(), settings.set({ lang: 'en' }), setStep(1))}>
                English
              </Button>
              <Button variant="glass" className="py-5 text-xl" onPress={() => (unlockAudio(), playIntroSound(), settings.set({ lang: 'bn' }), setStep(1))}>
                বাংলা
              </Button>
            </div>
          </>
        ) : (
          <>
            <h1 className="mt-10 flex items-center gap-3 text-2xl font-bold md:text-3xl">
              <Wifi className="h-7 w-7 text-bd-green" /> {isp ?? 'BDIX'}
            </h1>
            <p className="mt-2 text-white/70">{t('findingServers')}</p>
            <div className="no-scrollbar mt-6 max-h-[38vh] space-y-2 overflow-y-auto">
              {servers.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-xl bg-white/5 px-4 py-3 animate-fadeUp">
                  {s.reachable === undefined ? <Spinner className="h-5 w-5" /> : s.reachable ? <CheckCircle2 className="h-5 w-5 text-bd-green" /> : <CircleDashed className="h-5 w-5 text-white/30" />}
                  <span className={`min-w-0 flex-1 truncate ${s.reachable === false ? 'text-white/40' : ''}`}>{s.name}</span>
                  {s.reachable && <span className="text-xs text-white/50">{s.latencyMs} ms</span>}
                </div>
              ))}
              {(disc?.active || !servers.length) && (
                <Suspense fallback={null}>
                  <LazyDiscoveryBar />
                </Suspense>
              )}
            </div>
            <div className="mt-6">
              <p className="mb-2 text-sm text-white/50">{t('addMore')}</p>
              <Suspense fallback={null}>
                <LazyAddServerBox />
              </Suspense>
            </div>
            <div className="mt-8 flex gap-3">
              <Button autoFocus className="min-w-0 flex-1 whitespace-normal py-4 text-base sm:text-lg" onPress={() => settings.set({ onboarded: true })}>
                {ok.length ? `${t('start')} · ${ok.length} ${t('serversOnline')}` : t('start')}
              </Button>
            </div>
          </>
        )}
      </Zone>
    </div>
  );
}
