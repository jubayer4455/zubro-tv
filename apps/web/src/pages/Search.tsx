import { banglaToLatin, search, type Channel } from '@janala/core';
import { Mic, Radio, Search as SearchIcon, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TitleCard } from '../components/TitleCard';
import { F, FocusWrap, Zone } from '../components/ui';
import { t, useLang } from '../lib/i18n';
import { listen, setVoiceLang, VOICE_LANGS, voiceLang, voiceSupported, type VoiceLang } from '../lib/native';
import { isTV } from '../lib/platform';
import { toast, useStore } from '../lib/store';

const chanKey = (c: Channel) => c.name.toLowerCase().replace(/[^a-z0-9ঀ-৿]/g, '') || `${c.serverId}|${c.id}`;

export function Search() {
  useLang();
  const nav = useNavigate();
  const catalog = useStore((s) => s.catalog);
  const channels = useStore((s) => s.channels);
  const [q, setQ] = useState(() => {
    try {
      return sessionStorage.getItem('q') ?? '';
    } catch {
      return '';
    }
  });
  const deferredQ = useDeferredValue(q);
  const [listening, setListening] = useState(false);
  const [vlang, setVlang] = useState<VoiceLang>(voiceLang());
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem('q', q);
    } catch {
      /* no storage */
    }
  }, [q]);

  const results = useMemo(() => search(catalog, deferredQ, 80), [catalog, deferredQ]);
  const chans = useMemo(() => {
    const raw = deferredQ.trim().toLowerCase().replace(/[^a-z0-9ঀ-৿]/g, '');
    const lat = banglaToLatin(deferredQ).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (raw.length < 2 && lat.length < 2) return [];
    const seen = new Set<string>();
    const out: Channel[] = [];
    for (const c of channels) {
      const k = chanKey(c);
      if (seen.has(k)) continue;
      if ((raw.length >= 2 && k.includes(raw)) || (lat.length >= 2 && k.includes(lat))) {
        seen.add(k);
        out.push(c);
        if (out.length >= 16) break;
      }
    }
    return out;
  }, [channels, deferredQ]);

  const openChannel = (c: Channel) => {
    try {
      localStorage.setItem('janala:live-cat', 'all');
      localStorage.setItem('janala:live-last', chanKey(c));
    } catch {
      /* no storage */
    }
    nav('/live');
  };

  const mic = async () => {
    setListening(true);
    try {
      const said = await listen((partial) => setQ(partial), vlang);
      if (said) setQ(said);
    } catch {
      toast(t('voiceUnavailable'), 'err');
    } finally {
      setListening(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'BrowserSearch' || e.key === 'Search' || (e.key.length !== 1 && e.keyCode === 84)) {
        e.preventDefault();
        if (voiceSupported()) mic();
        else input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!isTV()) return;
    const id = window.setTimeout(() => input.current?.focus(), 300);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="px-4 pb-10 pt-6 md:px-12 md:pt-10">
      {isTV() && !q && (
        <div className="mb-5 flex items-center gap-4 rounded-2xl bg-white/10 px-6 py-4 text-2xl font-bold">
          <Mic className="h-8 w-8 shrink-0 text-brand" />
          {t('tvVoiceHint')}
        </div>
      )}
      <Zone className="flex items-center gap-3">
        <FocusWrap className="relative flex-1 rounded-2xl">
          <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-white/40" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={listening ? t('listening') : isTV() ? t('searchPhTv') : t('searchPh')}
            autoFocus
            enterKeyHint="search"
            className="w-full rounded-2xl border border-white/10 bg-white/5 py-4 pl-12 pr-12 text-lg outline-none placeholder:text-white/35 focus:border-white/40 focus:bg-white/10 md:text-xl"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-white/50 hover:bg-white/10">
              <X className="h-5 w-5" />
            </button>
          )}
        </FocusWrap>
        {voiceSupported() && (
          <F
            onPress={mic}
            title={t('speak')}
            className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl ${listening ? 'animate-pulseRing bg-brand' : 'bg-white/10 hover:bg-white/20'} [&.is-focused]:bg-white [&.is-focused]:text-black`}
          >
            <Mic className="h-6 w-6" />
          </F>
        )}
      </Zone>

      {voiceSupported() && (
        <Zone className="mt-3 flex items-center gap-2 text-sm text-white/50">
          <Mic className="h-4 w-4" />
          {VOICE_LANGS.map((l) => (
            <F
              key={l.code}
              onPress={() => (setVlang(l.code), setVoiceLang(l.code))}
              className={`rounded-full px-3 py-1 ${vlang === l.code ? 'bg-white text-black' : 'bg-white/10 text-white/70 hover:bg-white/20'} [&.is-focused]:ring-2 [&.is-focused]:ring-white`}
            >
              {l.label}
            </F>
          ))}
        </Zone>
      )}

      {chans.length > 0 && (
        <Zone className="no-scrollbar mt-6 flex gap-2 overflow-x-auto py-1">
          {chans.map((c) => (
            <F
              key={c.serverId + c.id}
              onPress={() => openChannel(c)}
              className="flex shrink-0 items-center gap-2 rounded-full bg-white/10 py-1.5 pl-1.5 pr-4 hover:bg-white/20 [&.is-focused]:bg-white [&.is-focused]:text-black"
            >
              <span className="grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-white">
                {c.logo ? (
                  <img
                    src={c.logo}
                    alt=""
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                    className="h-6 w-6 object-contain"
                  />
                ) : (
                  <Radio className="h-4 w-4 text-black" />
                )}
              </span>
              <span className="text-sm font-semibold">{c.name}</span>
            </F>
          ))}
        </Zone>
      )}

      {deferredQ && !results.length && !chans.length && <p className="mt-16 text-center text-white/50">{t('noResults')}</p>}
      <Zone className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(7.4rem,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(9.4rem,1fr))] md:gap-4">
        {results.map((tt, i) => (
          <TitleCard key={tt.key} title={tt} index={i} />
        ))}
      </Zone>
    </div>
  );
}
