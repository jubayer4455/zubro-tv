import { describe, expect, it } from 'vitest';
import { buildCatalog, buildRows } from '../src/catalog';
import { search } from '../src/search';
import type { RawItem } from '../src/types';

// a realistic big library: 30 000 files across 6 servers (lots of duplicates, like real BDIX)
const words = ['Love', 'War', 'King', 'Night', 'Dark', 'Return', 'Legend', 'City', 'Fire', 'Ghost', 'Story', 'Game', 'Run', 'Last', 'Blood', 'Moon', 'Sky', 'River', 'Storm', 'Dream'];
const cats = [['Hindi'], ['English'], ['Bangla'], ['South Indian', 'Dual Audio'], ['Korean'], ['Animation']];
const items: RawItem[] = [];
for (let i = 0; i < 30000; i++) {
  const t = `${words[i % 20]} ${words[(i * 7) % 20]} ${Math.floor(i / 6) % 4000}`;
  items.push({ serverId: 's' + (i % 6), ref: 'r' + i, title: t, year: 1990 + (i % 36), type: i % 9 ? 'movie' : 'series', categories: cats[i % 6], addedAt: i * 1000 });
}

describe('performance with a huge library', () => {
  it('merges 30k files and builds rows fast', () => {
    const t0 = performance.now();
    const cat = buildCatalog(items);
    const rows = buildRows(cat);
    const ms = performance.now() - t0;
    console.log(`catalog ${cat.length} titles, ${rows.length} rows in ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(3000);
  });
  it('search stays instant on every keystroke', () => {
    const cat = buildCatalog(items);
    search(cat, 'warm-up');
    const qs = ['l', 'lo', 'lov', 'love', 'love w', 'love war', 'ভালোবাসা', 'kng nigt', 'जंग'];
    const t0 = performance.now();
    for (const q of qs) search(cat, q);
    const per = (performance.now() - t0) / qs.length;
    console.log(`search: ${per.toFixed(1)} ms per keystroke over ${cat.length} titles`);
    expect(per).toBeLessThan(200);
  });
});
