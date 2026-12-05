import type { Title } from '@janala/core';
import { Info, Laptop, Play, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '../components/Nav';
import { Row } from '../components/Row';
import { BackdropMotion } from '../components/BackdropMotion';
import { Poster } from '../components/TitleCard';
import { Button, Empty, Zone } from '../components/ui';
import { canBrowseServers } from '../lib/http';
import { t, useLang } from '../lib/i18n';
import { useStore } from '../lib/store';

function Hero({ titles }: { titles: Title[] }) {
  const nav = useNavigate();
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  // while a trailer is playing the banner waits (rotates after ~40 s instead of 9 s)
  const [moving, setMoving] = useState(false);
  const title = titles[i % titles.length];
  // rotate every 9 s; pause while the remote/mouse is on the hero so "Play" never changes under you
  useEffect(() => {
    if (titles.length < 2 || hold) return;
    const t = setInterval(() => document.visibilityState === 'visible' && setI((x) => (x + 1) % titles.length), moving ? 40000 : 9000);
    return () => clearInterval(t);
  }, [titles.length, hold, moving, i]);
  if (!title) return null;
  const m = title.meta;
  const go = () => nav('/title/' + encodeURIComponent(title.key));
  return (
    <div
      className="relative h-[64vh] min-h-[27.5rem] w-full overflow-hidden [contain:paint] md:h-[82vh]"
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocusCapture={() => setHold(true)}
      onBlurCapture={() => setHold(false)}
    >
      <div key={title.key} className="absolute inset-0 animate-fadeIn">
        <BackdropMotion title={title} delay={3500} onPlaying={setMoving} />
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
                tabIndex={-1}
                onClick={() => setI(j)}
                className={`h-1.5 overflow-hidden rounded-full bg-white/25 transition-all duration-500 ${j === i % titles.length ? 'w-8' : 'w-1.5 hover:bg-white/50'}`}
              >
                {j === i % titles.length && !hold && <span key={moving ? 'm' : 's'} className="block h-full origin-left bg-white" style={{ animation: `progress ${moving ? 40 : 9}s linear both` }} />}
              </button>
            ))}
          </div>
        )}
      </Zone>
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
  // up to 6 featured titles: trending/new ones with artwork first
  const heroes = useMemo(() => {
    const pool = rows.find((r) => r.id === 'trending')?.items ?? rows.find((r) => r.id === 'new')?.items ?? [];
    const withArt = pool.filter((x) => x.meta?.backdrop);
    return (withArt.length >= 3 ? withArt : [...withArt, ...pool.filter((x) => !x.meta?.backdrop)]).filter((x) => !x.tags.includes('CAM')).slice(0, 6);
  }, [rows]);

  if (!canBrowseServers())
    return (
      <Empty
        icon={<Laptop className="h-8 w-8" />}
        title={t('needApp')}
        sub={t('needAppSub')}
        action={
          <a className="mt-2 rounded-xl bg-white px-5 py-3 font-semibold text-black" href="/#download">
            Download
          </a>
        }
      />
    );
  if (!rows.length) return !ready || scanning ? <Skeleton /> : <Empty icon={<Plus className="h-8 w-8" />} title={t('emptyTitle')} sub={t('emptySub')} action={<Button autoFocus onPress={() => nav('/servers')}>{t('addServer')}</Button>} />;

  return (
    <div className="pb-10">
      {heroes.length > 0 && <Hero titles={heroes} />}
      <div className="relative z-10 mt-2 md:-mt-32">
        {rows.map((r) => (
          <Row key={r.id} row={r} />
        ))}
      </div>
    </div>
  );
}
