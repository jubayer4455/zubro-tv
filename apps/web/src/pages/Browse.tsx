import { byCategory, freshness } from '@janala/core';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { Clapperboard, Radio, Server } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { TitleCard } from '../components/TitleCard';
import { Button, Chip, Empty, Zone } from '../components/ui';
import { canBrowseServers } from '../lib/http';
import { t, useLang } from '../lib/i18n';
import { useStore } from '../lib/store';

const CATS: [string, string, string][] = [
  ['all', 'All', 'সব'],
  ['Bangla', 'Bangla', 'বাংলা'],
  ['Hindi', 'Hindi', 'হিন্দি'],
  ['English', 'English', 'ইংরেজি'],
  ['South Indian', 'South', 'সাউথ'],
  ['Dual Audio', 'Dual Audio', 'ডুয়াল অডিও'],
  ['Korean', 'Korean', 'কোরিয়ান'],
  ['Animation', 'Animation', 'অ্যানিমেশন'],
  ['Anime', 'Anime', 'অ্যানিমে'],
  ['Documentary', 'Documentary', 'ডকুমেন্টারি'],
  ['Foreign', 'World', 'বিশ্ব'],
];

const PAGE = 120;

export function Browse() {
  const lang = useLang();
  const nav = useNavigate();
  const { id = 'movies' } = useParams();
  const catalog = useStore((s) => s.catalog);
  const rows = useStore((s) => s.rows);
  // the chosen category lives in the address (…/browse/movies?cat=South%20Indian), so coming back
  // from a movie returns to the same category instead of "All"
  const [params, setParams] = useSearchParams();
  const cat = params.get('cat') || 'all';
  const setCat = (k: string) => setParams(k === 'all' ? {} : { cat: k }, { replace: true });
  const [limit, setLimit] = useState(PAGE);
  const moreRef = useRef<HTMLDivElement>(null);
  const type = id === 'movies' ? 'movie' : id === 'series' ? 'series' : undefined;
  const row = rows.find((r) => r.id === id);
  // a filter chosen on "Movies" must not stick when you open "Series"
  useEffect(() => {
    setLimit(PAGE);
  }, [id]);

  const list = useMemo(() => {
    if (type) return byCategory(catalog, cat, type);
    // "See all" for a home row: same filter, whole catalog
    if (!row) return [];
    const keys = new Set(row.items.map((x) => x.key));
    const sample = row.items[0];
    const cats = sample ? sample.categories.filter((c) => row.items.every((x) => x.categories.includes(c))) : [];
    const more = cats.length ? catalog.filter((x) => cats.every((c) => x.categories.includes(c)) && !keys.has(x.key)) : [];
    return [...row.items, ...more.sort((a, b) => freshness(b) - freshness(a))];
  }, [catalog, cat, type, row]);

  // back from a movie: the remote lands on the same card again
  useEffect(() => {
    let last: string | null = null;
    try {
      last = sessionStorage.getItem('janala:last-title');
    } catch {
      /* no storage */
    }
    const i = last ? list.findIndex((x) => x.key === last) : -1;
    if (i < 0) return;
    if (i >= limit) setLimit(Math.ceil((i + 1) / PAGE) * PAGE);
    const t = window.setTimeout(() => setFocus('B:' + last), 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.length > 0]);

  useEffect(() => {
    const el = moreRef.current;
    if (!el || limit >= list.length || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setLimit((l) => Math.min(list.length, l + PAGE));
      },
      { rootMargin: '550px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [limit, list.length]);

  const heading = type ? (type === 'movie' ? (lang === 'bn' ? 'মুভি' : 'Movies') : lang === 'bn' ? 'সিরিজ' : 'TV & Web Series') : lang === 'bn' ? row?.titleBn : row?.title;

  if (!catalog.length && !canBrowseServers()) {
    return (
      <Empty
        icon={<Clapperboard className="h-8 w-8" />}
        title={lang === 'bn' ? 'লোকাল BDIX FTP মুভি ও সিরিজের জন্য Hub যুক্ত করুন' : 'Connect Local Hub for BDIX FTP Movies & Series'}
        sub={
          lang === 'bn'
            ? 'ব্রাউজারের HTTPS সিকিউরিটির কারণে লোকাল FTP সার্ভার সরাসরি খোলে না। সেটিংস বা সার্ভার পেজ থেকে PC Hub যুক্ত করুন, অথবা সরাসরি লাইভ টিভি চ্যানেল দেখুন।'
            : 'HTTPS browsers block direct LAN FTP connections. Connect a local PC Hub in Servers/Settings, or watch 600+ Live TV channels right now.'
        }
        action={
          <Zone className="flex flex-wrap justify-center gap-3">
            <Button autoFocus icon={<Radio className="h-5 w-5" />} onPress={() => nav('/live')}>
              {lang === 'bn' ? 'লাইভ টিভি দেখুন' : 'Watch Live TV'}
            </Button>
            <Button variant="glass" icon={<Server className="h-5 w-5" />} onPress={() => nav('/servers')}>
              {t('servers')}
            </Button>
          </Zone>
        }
      />
    );
  }

  return (
    <div className="px-4 pb-10 pt-6 md:px-12 md:pt-10">
      <h1 className="text-3xl font-black md:text-4xl">{heading}</h1>
      <p className="mt-1 text-sm text-white/50">{list.length.toLocaleString()} titles · newest first</p>
      {type && (
        <Zone className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:px-0">
          {CATS.map(([k, en, bn]) => (
            <Chip key={k} active={cat === k} onPress={() => (setCat(k), setLimit(PAGE))}>
              {lang === 'bn' ? bn : en}
            </Chip>
          ))}
        </Zone>
      )}
      <Zone className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(7.4rem,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(9.4rem,1fr))] md:gap-4">
        {list.slice(0, limit).map((tt, i) => (
          <TitleCard key={tt.key} title={tt} index={i} focusKey={'B:' + tt.key} />
        ))}
      </Zone>
      {list.length > limit && (
        <div ref={moreRef} className="mt-8 flex justify-center">
          <Chip onPress={() => setLimit(limit + PAGE)}>{lang === 'bn' ? 'আরও দেখুন' : 'Load more'}</Chip>
        </div>
      )}
    </div>
  );
}
