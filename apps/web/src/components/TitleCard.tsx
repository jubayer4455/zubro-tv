import type { Title } from '@janala/core';
import { memo, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { t } from '../lib/i18n';
import { useStore } from '../lib/store';
import { F } from './ui';

const GRADS = ['from-rose-600 to-orange-500', 'from-violet-600 to-fuchsia-500', 'from-emerald-600 to-teal-500', 'from-sky-600 to-indigo-500', 'from-amber-500 to-red-600'];

// In-memory dead poster URL cache so broken FTP cover guesses never trigger repeat 404s on scroll
const failedImgCache = new Set<string>();
function markImgFailed(url: string) {
  if (failedImgCache.size > 4000) failedImgCache.clear();
  failedImgCache.add(url);
}

function optimizePosterUrl(url: string): string {
  if (url.includes('image.tmdb.org/t/p/')) {
    return url.replace(/\/t\/p\/(original|w780|w500)\//, '/t/p/w342/');
  }
  return url;
}

const isHttpsPage = () => typeof location !== 'undefined' && location.protocol === 'https:';

/** Poster with a fallback chain: optimized TMDB → server poster → folder guesses → crisp generated card. */
export const Poster = memo(function Poster({ title, className = '' }: { title: Title; className?: string }) {
  const list = useMemo(() => {
    const httpsOrigin = isHttpsPage();
    const raw = [title.meta?.poster, title.poster, ...title.posterCandidates].filter(Boolean) as string[];
    const expanded: string[] = [];
    for (const item of raw) {
      const u = optimizePosterUrl(item);
      if (httpsOrigin && u.startsWith('http:')) continue; // avoid Mixed Content on HTTPS web
      if (!failedImgCache.has(u)) expanded.push(u);
      if (!httpsOrigin && u.startsWith('https:')) {
        const plain = 'http:' + u.slice(6);
        if (!failedImgCache.has(plain)) expanded.push(plain);
      }
    }
    return expanded;
  }, [title.meta?.poster, title.poster, title.posterCandidates]);

  const [i, setI] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const src = list[i];

  if (!src)
    return (
      <div className={`relative bg-gradient-to-br ${GRADS[title.title.length % GRADS.length]} ${className}`}>
        <div className="absolute inset-x-0 bottom-0 p-3">
          <div className="line-clamp-3 text-base font-bold leading-tight drop-shadow">{title.title}</div>
          {title.year && <div className="text-xs text-white/80">{title.year}</div>}
        </div>
      </div>
    );

  return (
    <div className={`poster-wrap overflow-hidden ${loaded ? 'is-loaded' : ''} ${className}`}>
      <img
        key={src}
        src={src}
        alt={title.title}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          markImgFailed(src);
          setLoaded(false);
          setI((prev) => prev + 1);
        }}
        className={`poster-img h-full w-full object-cover ${loaded ? 'is-loaded' : ''}`}
      />
    </div>
  );
});

export const TitleCard = memo(function TitleCard({
  title,
  wide = false,
  index = 0,
  focusKey,
}: {
  title: Title;
  wide?: boolean;
  index?: number;
  focusKey?: string;
}) {
  const nav = useNavigate();
  // O(1) direct title lookup instead of O(N) Object.entries().find() across all cards!
  const prog = useStore((s) => s.progressByTitle[title.key]);
  const isNew = title.addedAt && Date.now() - title.addedAt < 7 * 864e5;
  return (
    <F
      focusKey={focusKey}
      onPress={() => {
        try {
          sessionStorage.setItem('janala:last-title', title.key);
        } catch {
          /* no storage */
        }
        nav('/title/' + encodeURIComponent(title.key));
      }}
      style={index < 8 ? { animationDelay: `${index * 25}ms` } : undefined}
      className={`group relative shrink-0 animate-cardIn overflow-hidden rounded-xl bg-ink-800 shadow-card transition-transform duration-200 ease-out ${
        wide ? 'w-[16.25rem] md:w-[18.75rem]' : 'w-[7.4rem] sm:w-[8.75rem] md:w-[10rem] lg:w-[11rem]'
      } [&.is-focused]:z-10 [&.is-focused]:scale-[1.06] [&.is-focused]:shadow-focus hover:scale-[1.03]`}
    >
      <Poster title={title} className={`w-full ${wide ? 'aspect-video' : 'aspect-[2/3]'}`} />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-between p-1.5">
        {isNew ? <span className="rounded-md bg-brand px-1.5 py-0.5 text-[0.625rem] font-bold tracking-wide">{t('newBadge')}</span> : <span />}
        {title.quality && <span className="rounded-md bg-black/70 px-1.5 py-0.5 text-[0.625rem] font-semibold">{title.quality === '2160p' ? '4K' : title.quality.replace('p', 'P')}</span>}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-2 pt-8 text-left opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-[.is-focused]:opacity-100">
        <div className="line-clamp-2 text-sm font-semibold leading-tight">{title.title}</div>
        <div className="mt-0.5 text-[0.6875rem] text-white/70">
          {[title.year, title.meta?.rating ? '★ ' + title.meta.rating : null, title.sources.length > 1 ? `${title.sources.length} servers` : null].filter(Boolean).join(' · ')}
        </div>
      </div>
      {prog && prog.dur > 0 && (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
          <div className="h-full bg-brand" style={{ width: `${Math.min(100, (prog.pos / prog.dur) * 100)}%` }} />
        </div>
      )}
    </F>
  );
});
