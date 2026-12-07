import type { Row as RowT } from '@janala/core';
import { ChevronRight } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLang } from '../lib/i18n';
import { TitleCard } from './TitleCard';
import { F, Zone } from './ui';

const INITIAL_CARDS = 16;
const STEP_CARDS = 18;

export const Row = memo(function Row({ row, eager = false }: { row: RowT; eager?: boolean }) {
  const lang = useLang();
  const nav = useNavigate();
  const secRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(() => eager || typeof IntersectionObserver === 'undefined');
  const [visible, setVisible] = useState(INITIAL_CARDS);

  useEffect(() => {
    if (mounted) return;
    const el = secRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setMounted(true);
          io.disconnect();
        }
      },
      { rootMargin: '550px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mounted]);

  const onHorizontalScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (visible >= row.items.length) return;
    const el = e.currentTarget;
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 420) {
      setVisible((v) => Math.min(row.items.length, v + STEP_CARDS));
    }
  };

  return (
    <div ref={secRef}>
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
        {mounted ? (
          <div
            onScroll={onHorizontalScroll}
            onFocusCapture={() => {
              if (visible < row.items.length) setVisible((v) => Math.min(row.items.length, v + STEP_CARDS));
            }}
            className="no-scrollbar flex gap-2.5 overflow-x-auto px-4 py-3 md:gap-3.5 md:px-12"
          >
            {row.items.slice(0, visible).map((tt, i) => (
              <TitleCard key={tt.key} title={tt} index={i} />
            ))}
          </div>
        ) : (
          <div className="h-[13.5rem] sm:h-[15.5rem] md:h-[17.5rem]" />
        )}
      </Zone>
    </div>
  );
});
