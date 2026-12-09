import type { Episode, MediaFile } from '@janala/core';
import { ArrowLeft, ExternalLink, Play, Server, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { norm } from '@janala/core';
import { Poster } from '../components/TitleCard';
import { Button, Chip, Empty, F, Spinner, Zone } from '../components/ui';
import { ensureMeta, resolveTitle, type SourceOption } from '../lib/engine';
import { t, useLang } from '../lib/i18n';
import { openExternal } from '../lib/native';
import { setPlayback, type Playback } from './Player';
import { BackdropMotion } from '../components/BackdropMotion';
import { useStore } from '../lib/store';

function fmtSize(b?: number) {
  if (!b) return '';
  return b > 1e9 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB';
}

export function TitlePage() {
  useLang();
  const nav = useNavigate();
  const { key = '' } = useParams();
  const ready = useStore((s) => s.ready);
  const title = useStore((s) => s.catalog.find((x) => x.key === decodeURIComponent(key)));
  const progress = useStore((s) => s.progress);
  const [opts, setOpts] = useState<SourceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState(0);
  const [season, setSeason] = useState<number | null>(null);

  useEffect(() => {
    if (!title) return;
    ensureMeta(title);
    setOpts([]);
    setLoading(true);
    resolveTitle(title, (o) => setOpts((p) => [...p, o].sort((a, b) => (a.server.latencyMs ?? 9e9) - (b.server.latencyMs ?? 9e9)))).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title?.key]);

  const cur = opts[sel];
  const seasons = useMemo(() => [...new Set(cur?.episodes?.map((e) => e.season) ?? [])], [cur]);
  const curSeason = season ?? seasons[0] ?? 1;

  if (!title) {
    if (!ready) {
      return (
        <div className="grid min-h-[60vh] place-items-center">
          <Spinner />
        </div>
      );
    }
    return <Empty icon={<Server className="h-8 w-8" />} title={t('noResults')} />;
  }
  const m = title.meta;

  const toPlayback = (file: MediaFile, label: string, alternatives: MediaFile[], ep?: Episode): Playback => {
    const pkey = `${title.key}|${ep ? `${ep.season}x${ep.episode}` : 'movie'}`;
    const eps = [...(cur?.episodes ?? [])].sort((a, b) => a.season - b.season || a.episode - b.episode);
    const i = ep ? eps.findIndex((e) => e.season === ep.season && e.episode === ep.episode) : -1;
    const nx = i >= 0 ? eps[i + 1] : undefined;
    return {
      file, alternatives, title: m?.title ?? title.title, label, progressKey: pkey, poster: m?.backdrop, imdbId: m?.imdbId, type: title.type, season: ep?.season, episode: ep?.episode,
      next: nx?.files[0] ? () => toPlayback(nx.files[0], `S${nx.season} E${nx.episode}`, nx.files.slice(1), nx) : undefined,
    };
  };
  const play = (file: MediaFile, label: string, alternatives: MediaFile[], ep?: Episode) => {
    setPlayback(toPlayback(file, label, alternatives, ep));
    nav('/play');
  };

  const bestMovie = () => {
    const all = opts.flatMap((o) => o.files);
    if (all.length) play(all[0], title.title, all.slice(1));
  };
  const firstEp = cur?.episodes?.[0];
  const resumeEntry = Object.entries(progress).filter(([k]) => k.startsWith(title.key + '|')).sort((a, b) => b[1].at - a[1].at)[0];

  return (
    <div className="relative min-h-screen pb-16">
      <div className="absolute inset-x-0 top-0 h-[80vh] overflow-hidden [contain:paint]">
        <BackdropMotion title={title} files={opts.flatMap((o) => o.files)} delay={1800} className={m?.backdrop ? 'opacity-70' : ''} />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/70 to-ink-950/10" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-ink-950/95 via-ink-950/50 to-transparent" />
      </div>

      <Zone className="relative px-4 pt-5 md:px-12 md:pt-10">
        <Button variant="ghost" icon={<ArrowLeft className="h-5 w-5" />} onPress={() => nav(-1)} className="-ml-3 px-3">
          {t('back')}
        </Button>
        <div className="mt-6 flex flex-col gap-6 md:flex-row md:gap-10">
          <Poster title={title} className="aspect-[2/3] w-40 shrink-0 animate-cardIn rounded-2xl shadow-2xl ring-1 ring-white/10 md:w-64" />
          <div className="min-w-0 max-w-3xl flex-1 animate-fadeUp">
            <h1 className="text-3xl font-black leading-tight md:text-5xl">{m?.title ?? title.title}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-white/75">
              {title.year && <span>{title.year}</span>}
              {m?.rating && (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-[#f5c518] px-1.5 py-0.5 text-xs font-black text-black">
                  IMDb <span className="text-sm">{m.rating}</span>
                </span>
              )}
              {m?.runtime && <span>{m.runtime}</span>}
              {title.quality && <span className="rounded border border-white/30 px-1.5">{title.quality}</span>}
              {title.tags.filter((x) => x !== 'HEVC').slice(0, 4).map((g) => (
                <span key={g} className="rounded bg-white/10 px-2 py-0.5 text-xs">
                  {g}
                </span>
              ))}
              {m?.genres?.slice(0, 3).map((g) => (
                <span key={g} className="text-white/55">
                  {g}
                </span>
              ))}
            </div>
            {(m?.overview || cur?.overview) && <p className="mt-4 text-[15px] leading-relaxed text-white/80 md:text-base">{m?.overview || cur?.overview}</p>}
            {(m?.director?.length || m?.cast?.length) && (
              <div className="mt-3 space-y-1 text-sm text-white/60">
                {m?.director?.length ? (
                  <p>
                    <span className="text-white/40">{t('director')}:</span> {m.director.join(', ')}
                  </p>
                ) : null}
                {m?.cast?.length ? (
                  <p className="line-clamp-2">
                    <span className="text-white/40">{t('cast')}:</span> {m.cast.join(', ')}
                  </p>
                ) : null}
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-3">
              {title.type === 'movie' ? (
                <Button autoFocus disabled={!opts.length} icon={loading && !opts.length ? <Spinner className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />} onPress={bestMovie} className="px-8 text-base">
                  {resumeEntry ? t('resume') : t('play')}
                </Button>
              ) : (
                firstEp && (
                  <Button autoFocus icon={<Play className="h-5 w-5 fill-current" />} onPress={() => play(firstEp.files[0], firstEp.title, firstEp.files.slice(1), firstEp)} className="px-8 text-base">
                    {t('play')} S{firstEp.season} E{firstEp.episode}
                  </Button>
                )
              )}
              {cur?.files[0] && (
                <Button variant="glass" icon={<ExternalLink className="h-5 w-5" />} onPress={() => openExternal(cur.files[0].url, title.title)}>
                  {t('openExternal')}
                </Button>
              )}
            </div>

            {/* servers & qualities */}
            <h3 className="mt-9 text-sm font-semibold uppercase tracking-widest text-white/50">{t('chooseServer')}</h3>
            <Zone className="mt-3 flex flex-wrap gap-2">
              {opts.map((o, i) => (
                <F
                  key={o.server.id + i}
                  onPress={() => (setSel(i), setSeason(null))}
                  className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm ${
                    i === sel ? 'border-white bg-white/15' : 'border-white/10 bg-white/5 hover:bg-white/10'
                  } [&.is-focused]:border-white [&.is-focused]:bg-white [&.is-focused]:text-black`}
                >
                  <Zap className={`h-4 w-4 ${(o.server.latencyMs ?? 999) < 150 ? 'text-bd-green' : 'text-amber-400'}`} />
                  <span className="font-semibold">{o.server.name}</span>
                  <span className="opacity-60">{o.server.latencyMs ?? '?'} ms</span>
                </F>
              ))}
              {loading && <Spinner className="m-2 h-5 w-5" />}
            </Zone>

            {title.type === 'movie' && cur && (
              <Zone className="mt-4 space-y-2">
                {cur.files.map((f) => (
                  <F
                    key={f.url}
                    onPress={() => play(f, title.title, cur.files.filter((x) => x !== f))}
                    className="flex w-full items-center gap-3 rounded-xl bg-white/5 px-4 py-3 text-left hover:bg-white/10 [&.is-focused]:bg-white [&.is-focused]:text-black"
                  >
                    <Play className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-sm">{f.format === 'web' ? t('openSite') : f.name}</span>
                    <span className="shrink-0 text-xs opacity-60">{[f.quality, fmtSize(f.size)].filter(Boolean).join(' · ')}</span>
                  </F>
                ))}
              </Zone>
            )}

            {cur?.episodes && (
              <>
                <h3 className="mt-9 text-sm font-semibold uppercase tracking-widest text-white/50">{t('episodes')}</h3>
                {seasons.length > 1 && (
                  <Zone className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
                    {seasons.map((s) => (
                      <Chip key={s} active={s === curSeason} onPress={() => setSeason(s)}>
                        {t('season')} {s}
                      </Chip>
                    ))}
                  </Zone>
                )}
                <Zone className="mt-3 grid gap-2 sm:grid-cols-2">
                  {cur.episodes
                    .filter((e) => e.season === curSeason)
                    .map((e) => {
                      const p = progress[`${title.key}|${e.season}x${e.episode}`];
                      return (
                        <F
                          key={e.season + 'x' + e.episode + e.files[0]?.url}
                          onPress={() => play(e.files[0], `S${e.season} E${e.episode}`, e.files.slice(1), e)}
                          className="relative flex items-center gap-3 overflow-hidden rounded-xl bg-white/5 px-4 py-3 text-left hover:bg-white/10 [&.is-focused]:bg-white [&.is-focused]:text-black"
                        >
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-black/40 text-sm font-bold">{e.episode}</span>
                          <span className="min-w-0 flex-1 truncate text-sm">
                            {t('episode')} {e.episode}
                            {e.title && norm(e.title) !== norm(title.title) && !/^(episode|ep)\s*\d+$/i.test(e.title) ? <span className="opacity-60"> · {e.title}</span> : null}
                          </span>
                          {p && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-brand" style={{ width: `${(p.pos / p.dur) * 100}%` }} />}
                        </F>
                      );
                    })}
                </Zone>
              </>
            )}
            {!loading && !opts.length && <p className="mt-4 text-white/50">{t('notReachable')}</p>}
          </div>
        </div>
      </Zone>
    </div>
  );
}
