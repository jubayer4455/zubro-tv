import type { Row as RowT } from '@janala/core';
import { ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLang } from '../lib/i18n';
import { TitleCard } from './TitleCard';
import { F, Zone } from './ui';

export function Row({ row }: { row: RowT }) {
  const lang = useLang();
  const nav = useNavigate();
  return (
    <Zone as="section" className="row-section mb-6 md:mb-9">
      <div className="mb-2 flex items-end justify-between px-4 md:px-12">
        <h2 className="text-lg font-bold tracking-tight md:text-2xl">{lang === 'bn' ? row.titleBn : row.title}</h2>
        {row.id !== 'continue' && (
          <F
            onPress={() => nav('/browse/' + row.id)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-white/60 hover:text-white [&.is-focused]:bg-white [&.is-focused]:text-black"
          >
            {lang === 'bn' ? 'সব দেখুন' : 'See all'} <ChevronRight className="h-4 w-4" />
          </F>
        )}
      </div>
      <div className="no-scrollbar flex gap-2.5 overflow-x-auto scroll-smooth px-4 py-3 md:gap-3.5 md:px-12">
        {row.items.map((tt, i) => (
          <TitleCard key={tt.key} title={tt} index={i} />
        ))}
      </div>
    </Zone>
  );
}
