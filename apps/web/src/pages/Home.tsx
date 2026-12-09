import type { Channel, Title } from '@janala/core';
import { Info, Play, Plus, Radio, Server } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BackdropMotion } from '../components/BackdropMotion';
import { Logo } from '../components/Nav';
import { Row } from '../components/Row';
import { Poster } from '../components/TitleCard';
import { Button, Empty, F, Zone } from '../components/ui';
import { canBrowseServers } from '../lib/http';
import { t, useLang } from '../lib/i18n';
import { useStore } from '../lib/store';

const chanKey = (c: Channel) => c.name.toLowerCase().replace(/[^a-z0-9ঀ-৿]/g, '') || `${c.serverId}|${c.id}`;

function Hero({ titles }: { titles: Title[] }) {
  const nav = useNavigate();
  const boxRef = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  const [inView, setInView] = useState(true);
  const [moving, setMoving] = useState(false);
  const title = titles[i % titles.length];

  // Auto-pause Hero rotation & background video trailer when scrolled down past the hero
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.12 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (titles.length < 2 || hold || !inView) return;
    const timer = setInterval(() => document.visibilityState === 'visible' && setI((x) => (x + 1) % titles.length), moving ? 40000 : 9000);
    return () => clearInterval(timer);
  }, [titles.length, hold, inView, moving, i]);

  if (!title) return null;
  const m = title.meta;
  const go = () => nav('/title/' + encodeURIComponent(title.key));
  return (
    <div
      ref={boxRef}
      className="relative h-[64vh] min-h-[27.5rem] w-full overflow-hidden [contain:paint] md:h-[82vh]"
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocusCapture={() => setHold(true)}
      onBlurCapture={() => setHold(false)}
    >
      <div key={title.key} className="absolute inset-0 animate-fadeIn">
        <BackdropMotion title={title} delay={3500} paused={!inView} onPlaying={setMoving} />
        {!m?.backdrop && (
          <div className="absolute bottom-[24%] right-[8%] hidden aspect-[2/3] h-[62%] rotate-[4deg] animate-cardIn overflow-hidden rounded-3xl shadow-2xl ring-1 ring-white/20 md:block">
            <Poster title={title} className="h-full w-full" />
          </div>
        )}
      </div>
      <div className="absolute inset-0 bg-gradient-to-r from-ink-950 via-ink-950/60 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-transparent to-ink-950/40" />
      <div className="absolute left-4 top-4 md:hidden">
        <Logo />
      </div>
      <Zone className="absolute bottom-[6%] left-4 right-4 max-w-2xl md:bottom-[22%] md:left-12">
        <div key={title.key} className="animate-pageIn">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.2em] text-white/70">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" /> {title.type === 'series' ? 'Series' : 'Film'}
            {title.quality && <span className="rounded border border-white/30 px-1.5 py-0.5 tracking-normal">{title.quality}</span>}
            {title.addedAt && Date.now() - title.addedAt < 7 * 864e5 && <span className="rounded bg-brand px-1.5 py-0.5 tracking-normal text-white">{t('newBadge')}</span>}
          </div>
          <h1 className="text-4xl font-black leading-[1.05] drop-shadow-2xl md:text-6xl">{m?.title ?? title.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-white/80">
            {title.year && <span>{title.year}</span>}
            {m?.rating && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#f5c518] px-1.5 py-0.5 text-xs font-black text-black">
                IMDb <span className="text-sm">{m.rating}</span>
              </span>
            )}
            {m?.genres?.slice(0, 3).map((g) => (
              <span key={g} className="text-white/60">
                {g}
              </span>
            ))}
          </div>
          {m?.overview && <p className="mt-4 line-clamp-3 max-w-xl text-[15px] leading-relaxed text-white/80 md:text-base">{m.overview}</p>}
        </div>
        <div className="mt-6 flex items-center gap-3">
          <Button autoFocus icon={<Play className="h-5 w-5 fill-current" />} onPress={go} className="px-7 text-base">
            {t('play')}
          </Button>
          <Button variant="glass" icon={<Info className="h-5 w-5" />} onPress={go} className="text-base">
            {t('moreInfo')}
          </Button>
        </div>
        {titles.length > 1 && (
          <div className="mt-6 flex gap-1.5" aria-hidden>
            {titles.map((x, j) => (
              <button
                key={x.key}
                type="button"
                tabIndex={-1}
                onClick={() => setI(j)}
                className={`h-1.5 overflow-hidden rounded-full bg-white/25 transition-all duration-500 ${j === i % titles.length ? 'w-8' : 'w-1.5 hover:bg-white/50'}`}
              >
                {j === i % titles.length && !hold && inView && <span key={moving ? 'm' : 's'} className="block h-full origin-left bg-white" style={{ animation: `progress ${moving ? 40 : 9}s linear both` }} />}
              </button>
            ))}
          </div>
        )}
      </Zone>
    </div>
  );
}

const HomeChannelThumb = memo(function HomeChannelThumb({ c }: { c: Channel }) {
  const [bad, setBad] = useState(false);
  if (!c.logo || bad) {
    return <span className="px-1 text-center text-xs font-black leading-tight text-black/75">{c.name.replace(/\b(HD|TV)\b/g, '').trim().slice(0, 14)}</span>;
  }
  return <img src={c.logo} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} className="max-h-full max-w-full object-contain" />;
});

/** Web-browser Home showcase: instant access to all Live TV categories without any intrusive download wall. */
function WebLiveHome() {
  const lang = useLang();
  const nav = useNavigate();
  const channels = useStore((s) => s.channels);

  const grouped = useMemo(() => {
    const map = new Map<string, Channel[]>();
    const seen = new Set<string>();
    for (const c of channels) {
      const k = chanKey(c);
      if (seen.has(k)) continue;
      seen.add(k);
      const cat = c.category || (lang === 'bn' ? 'লাইভ চ্যানেল' : 'Live Channels');
      const arr = map.get(cat);
      if (arr) arr.push(c);
      else map.set(cat, [c]);
    }
    return [...map.entries()];
  }, [channels, lang]);

  const openCh = (c: Channel) => {
    try {
      localStorage.setItem('janala:live-cat', 'all');
      localStorage.setItem('janala:live-last', chanKey(c));
    } catch {}
    nav('/live');
  };

  return (
    <div className="px-4 pb-14 pt-5 md:px-12 md:pt-10">
      <div className="mb-4 md:hidden">
        <Logo />
      </div>
      <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-emerald-950/70 via-ink-900 to-ink-950 p-6 md:p-10">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-bd-green/20 px-3 py-1 text-xs font-bold text-bd-green">
          <span className="h-2 w-2 animate-pulse rounded-full bg-bd-green" /> LIVE TV READY
        </div>
        <h1 className="max-w-2xl text-3xl font-black leading-tight md:text-5xl">
          {lang === 'bn' ? 'বাংলাদেশ, বাংলা, ইন্ডিয়ান ও স্পোর্টস লাইভ টিভি' : 'Bangladesh, Bangla, Indian & Sports Live TV'}
        </h1>
        <p className="mt-3 max-w-xl text-sm text-white/65 md:text-base">
          {lang === 'bn'
            ? `${channels.length || '৬০০+'}+ সচল লাইভ চ্যানেল সরাসরি ব্রাউজারেই দেখুন। আর লোকাল BDIX FTP মুভি দেখতে সার্ভার পেজে Hub যুক্ত করুন।`
            : `Watch ${channels.length || '600+'}+ live TV channels right here, or connect a local Hub in Servers for BDIX FTP movies.`}
        </p>
        <Zone className="mt-6 flex flex-wrap gap-3">
          <Button autoFocus icon={<Radio className="h-5 w-5" />} onPress={() => nav('/live')} className="px-7 text-base">
            {lang === 'bn' ? 'লাইভ টিভি চালান' : 'Watch Live TV'}
          </Button>
          <Button variant="glass" icon={<Server className="h-5 w-5" />} onPress={() => nav('/servers')} className="text-base">
            {t('servers')}
          </Button>
        </Zone>
      </div>

      <div className="mt-8 space-y-7">
        {grouped.map(([catName, list]) => (
          <Zone key={catName} as="section" className="row-section">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-lg font-bold md:text-2xl">{catName}</h2>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem('janala:live-cat', catName);
                  } catch {}
                  nav('/live');
                }}
                className="text-sm text-white/60 hover:text-white"
              >
                {lang === 'bn' ? 'সব দেখুন →' : 'See all →'}
              </button>
            </div>
            <div className="no-scrollbar flex gap-3 overflow-x-auto py-1.5">
              {list.slice(0, 18).map((c) => (
                <F
                  key={c.serverId + c.id}
                  onPress={() => openCh(c)}
                  className="flex w-32 shrink-0 flex-col items-center gap-2 rounded-2xl bg-white/5 p-3 transition-transform duration-150 hover:-translate-y-0.5 hover:bg-white/10 md:w-36 [&.is-focused]:bg-white [&.is-focused]:text-black"
                >
                  <div className="grid aspect-video w-full place-items-center overflow-hidden rounded-xl bg-slate-200 p-1.5">
                    <HomeChannelThumb c={c} />
                  </div>
                  <span className="line-clamp-1 text-center text-xs font-semibold">{c.name}</span>
                </F>
              ))}
            </div>
          </Zone>
        ))}
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-10 px-4 pt-[50vh] md:px-12">
      {[0, 1, 2].map((r) => (
        <div key={r}>
          <div className="mb-3 h-6 w-48 rounded bg-white/5" />
          <div className="flex gap-3 overflow-hidden">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="relative aspect-[2/3] w-[10rem] shrink-0 overflow-hidden rounded-xl bg-white/5">
                <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/5 to-transparent" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Home() {
  useLang();
  const nav = useNavigate();
  const rows = useStore((s) => s.rows);
  const ready = useStore((s) => s.ready);
  const scanning = useStore((s) => s.scan.active || s.servers.some((x) => x.enabled !== false && x.reachable === undefined));

  const heroes = useMemo(() => {
    const pool = rows.find((r) => r.id === 'trending')?.items ?? rows.find((r) => r.id === 'new')?.items ?? [];
    const withArt = pool.filter((x) => x.meta?.backdrop);
    return (withArt.length >= 3 ? withArt : [...withArt, ...pool.filter((x) => !x.meta?.backdrop)]).filter((x) => !x.tags.includes('CAM')).slice(0, 6);
  }, [rows]);

  if (!canBrowseServers()) return <WebLiveHome />;
  if (!rows.length) return !ready || scanning ? <Skeleton /> : <Empty icon={<Plus className="h-8 w-8" />} title={t('emptyTitle')} sub={t('emptySub')} action={<Button autoFocus onPress={() => nav('/servers')}>{t('addServer')}</Button>} />;

  return (
    <div className="pb-10">
      {heroes.length > 0 && <Hero titles={heroes} />}
      <div className="relative z-10 mt-2 md:-mt-32">
        {rows.map((r, idx) => (
          <Row key={r.id} row={r} eager={idx < 2} />
        ))}
      </div>
    </div>
  );
}
