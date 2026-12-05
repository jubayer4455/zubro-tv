import type { Title } from '@janala/core';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { t } from '../lib/i18n';
import { useStore } from '../lib/store';
import { F } from './ui';

const GRADS = ['from-rose-600 to-orange-500', 'from-violet-600 to-fuchsia-500', 'from-emerald-600 to-teal-500', 'from-sky-600 to-indigo-500', 'from-amber-500 to-red-600'];

/** Poster with a fallback chain: TMDB → server poster → folder guesses → pretty generated card. */
export function Poster({ title, className = '' }: { title: Title; className?: string }) {
  // each https picture gets a plain-http twin right after it: old TVs that can't check a newer
  // https certificate still show the cover
  const list = ([title.meta?.poster, title.poster, ...title.posterCandidates].filter(Boolean) as string[]).flatMap((u) =>
    u.startsWith('https:') ? [u, 'http:' + u.slice(6)] : [u],
  );
  const [i, setI] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const src = list[i];
  if (!src)
    return (
      // text pinned to the bottom with absolute positioning (not flex), so the old-TV aspect-ratio
      // fallback in postcss.config.js can't push it around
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
          setLoaded(false);
          setI(i + 1);
        }}
        className={`poster-img h-full w-full object-cover ${loaded ? 'is-loaded' : ''}`}
      />
    </div>
  );
}

export function TitleCard({ title, wide = false, index = 0, focusKey }: { title: Title; wide?: boolean; index?: number; focusKey?: string }) {
  const nav = useNavigate();
  const prog = useStore((s) => Object.entries(s.progress).find(([k]) => k.startsWith(title.key + '|'))?.[1]);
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
      style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}
      className={`group relative shrink-0 animate-cardIn overflow-hidden rounded-xl bg-ink-800 shadow-card transition-[transform,box-shadow] duration-300 ease-out ${
        wide ? 'w-[16.25rem] md:w-[18.75rem]' : 'w-[7.4rem] sm:w-[8.75rem] md:w-[10rem] lg:w-[11rem]'
      } [&.is-focused]:z-10 [&.is-focused]:scale-[1.08] [&.is-focused]:shadow-focus hover:scale-[1.04]`}
    >
      <Poster title={title} className={`w-full ${wide ? 'aspect-video' : 'aspect-[2/3]'}`} />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-between p-1.5">
        {isNew ? <span className="rounded-md bg-brand px-1.5 py-0.5 text-[0.625rem] font-bold tracking-wide">{t('newBadge')}</span> : <span />}
        {title.quality && <span className="rounded-md bg-black/70 px-1.5 py-0.5 text-[0.625rem] font-semibold">{title.quality === '2160p' ? '4K' : title.quality.replace('p', 'P')}</span>}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-2 pt-8 text-left opacity-0 transition group-hover:opacity-100 group-[.is-focused]:opacity-100">
        <div className="line-clamp-2 text-sm font-semibold leading-tight">{title.title}</div>
        <div className="mt-0.5 text-[0.6875rem] text-white/70">
          {[title.year, title.meta?.rating ? '★ ' + title.meta.rating : null, title.sources.length > 1 ? `${title.sources.length} servers` : null].filter(Boolean).join(' · ')}
        </div>
      </div>
      {prog && (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
          <div className="h-full bg-brand" style={{ width: `${Math.min(100, (prog.pos / prog.dur) * 100)}%` }} />
        </div>
      )}
    </F>
  );
}
