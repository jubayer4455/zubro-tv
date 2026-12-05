import { Clapperboard, Home, Radio, Search, Server, Settings, Tv } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { t, useLang, type TKey } from '../lib/i18n';
import { useStore } from '../lib/store';
import { F, Zone } from './ui';

const ITEMS: { to: string; icon: typeof Home; label: TKey }[] = [
  { to: '/search', icon: Search, label: 'search' },
  { to: '/', icon: Home, label: 'home' },
  { to: '/browse/movies', icon: Clapperboard, label: 'movies' },
  { to: '/browse/series', icon: Tv, label: 'series' },
  { to: '/live', icon: Radio, label: 'live' },
  { to: '/servers', icon: Server, label: 'servers' },
  { to: '/settings', icon: Settings, label: 'settings' },
];

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2 select-none">
      <img src="./icon.svg" alt="ZUBRO TV" className={small ? 'h-9 w-9' : 'h-11 w-11'} />
      {!small && (
        <span className="flex flex-col leading-none">
          <span className="font-bn text-[1.65rem] font-semibold">জুব্রো টিভি</span>
          <span className="mt-1 text-[0.6rem] font-semibold tracking-[.45em] text-amber-400">ZUBRO TV</span>
        </span>
      )}
    </div>
  );
}

export function SideNav() {
  useLang();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const scan = useStore((s) => s.scan);
  return (
    <Zone as="nav" focusKey="NAV" trapVertical className="group/nav fixed inset-y-0 left-0 z-40 hidden w-[4.75rem] flex-col items-center gap-1 bg-gradient-to-r from-black via-black/80 to-transparent py-6 md:flex">
      <div className="mb-6">
        <Logo small />
      </div>
      {ITEMS.map(({ to, icon: Icon, label }) => {
        const active = to === '/' ? pathname === '/' : pathname.startsWith(to);
        return (
          <F
            key={to}
            onPress={() => nav(to)}
            title={t(label)}
            className={`relative grid h-12 w-12 place-items-center rounded-2xl ${active ? 'text-white' : 'text-white/50'} hover:bg-white/10 hover:text-white [&.is-focused]:bg-white [&.is-focused]:text-black`}
          >
            <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} />
            {active && <span className="absolute -left-3 top-1/2 h-6 w-1 -translate-y-1/2 rounded-full bg-brand" />}
            <span className="pointer-events-none absolute left-14 whitespace-nowrap rounded-lg bg-white px-2.5 py-1 text-sm font-semibold text-black opacity-0 shadow-lg transition group-[.is-focused]:opacity-100 [.is-focused>&]:opacity-100">
              {t(label)}
            </span>
          </F>
        );
      })}
      {scan.active && (
        <div className="mt-auto flex flex-col items-center gap-1 text-[0.625rem] text-white/50" title={t('scanning')}>
          <span className="h-2 w-2 animate-ping rounded-full bg-bd-green" />
          {scan.items || ''}
        </div>
      )}
    </Zone>
  );
}

export function BottomNav() {
  useLang();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const items = ITEMS.filter((i) => i.to !== '/settings');
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-white/5 bg-ink-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      {items.map(({ to, icon: Icon, label }) => {
        const active = to === '/' ? pathname === '/' : pathname.startsWith(to);
        return (
          <button key={to} onClick={() => nav(to)} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[0.625rem] ${active ? 'text-white' : 'text-white/45'}`}>
            <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.8} />
            {t(label)}
          </button>
        );
      })}
    </nav>
  );
}
