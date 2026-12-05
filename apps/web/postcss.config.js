import presetEnv from 'postcss-preset-env';

/**
 * Smart TVs keep old browser engines for years (2019 Samsung, Tizen 5.0 ≈ Chrome 63; Tizen 4 ≈ Chrome 56,
 * webOS 4 ≈ Chrome 53). Tailwind writes modern CSS those engines ignore:
 *  - `rgb(255 255 255 / .5)` colours → text and buttons turn invisible  → rewritten to rgba() by preset-env
 *  - `inset: 0` → overlays lose their position                          → rewritten to top/right/bottom/left
 *  - `aspect-ratio` (Chrome 88+) → posters and the live player collapse → padding fallback below
 *  - `:where()` (Chrome 88+) in Tailwind's reset → the whole rule is dropped, every <button> keeps the
 *    browser's grey background                                         → unwrapped below
 *  - `gap` on grid (Chrome 66+) → also written as `grid-gap`; `gap` on flex (Chrome 84+) → margins on
 *    `html.no-flexgap` (set in main.tsx after a quick feature test)
 */
const oldEngineFixes = () => ({
  postcssPlugin: 'janala-old-engine-fixes',
  Rule(rule) {
    // input:where([type=button]) → input[type=button]   (only simple, comma-free contents)
    if (rule.selector.includes(':where(')) rule.selector = rule.selector.replace(/:where\(([^(),]*(?:\([^()]*\))?[^(),]*)\)/g, '$1');
  },
  Declaration(decl) {
    // min()/max() (Chrome 79+): put a plain value first, so old engines keep a sensible size
    if (!/\b(min|max)\(/.test(decl.value) || decl.prev()?.prop === decl.prop) return;
    const plain = decl.value.replace(/\b(?:min|max)\(([^,()]+),[^()]*\)/g, '$1');
    if (plain !== decl.value && !/\b(min|max)\(/.test(plain)) decl.cloneBefore({ value: plain });
  },
  DeclarationExit: {
    gap(decl) {
      if (decl.parent.some((d) => d.type === 'decl' && d.prop === 'grid-gap')) return;
      decl.cloneBefore({ prop: 'grid-gap' });
    },
    'row-gap'(decl) {
      if (!decl.parent.some((d) => d.type === 'decl' && d.prop === 'grid-row-gap')) decl.cloneBefore({ prop: 'grid-row-gap' });
    },
    'column-gap'(decl) {
      if (!decl.parent.some((d) => d.type === 'decl' && d.prop === 'grid-column-gap')) decl.cloneBefore({ prop: 'grid-column-gap' });
    },
  },
  OnceExit(root, { Rule }) {
    // flex gap → margins between children, only where the engine can't do flex gap
    const made = new Set();
    root.walkRules((rule) => {
      if (!/^\.(?:[a-z]+\\:)?gap-(x-|y-)?[\w.\\[\]/-]+$/.test(rule.selector) || made.has(rule)) return;
      const d = rule.nodes.find((n) => n.type === 'decl' && (n.prop === 'gap' || n.prop === 'column-gap' || n.prop === 'row-gap'));
      if (!d) return;
      const cls = rule.selector;
      const x = d.prop === 'row-gap' ? null : d.value.split(/\s+/).pop();
      const y = d.prop === 'column-gap' ? null : d.value.split(/\s+/)[0];
      const out = [];
      if (x) out.push(new Rule({ selector: `html.no-flexgap .flex${cls}>*+*,html.no-flexgap .inline-flex${cls}>*+*` }).append({ prop: 'margin-left', value: x }));
      if (y) out.push(new Rule({ selector: `html.no-flexgap .flex-col${cls}>*+*` }).append({ prop: 'margin-left', value: '0' }, { prop: 'margin-top', value: y }));
      for (const r of out) made.add(r);
      let at = rule;
      for (const r of out) (at.after(r), (at = r));
    });
  },
});
oldEngineFixes.postcss = true;
const ratioFallback = () => ({
  postcssPlugin: 'janala-aspect-ratio-fallback',
  OnceExit(root, { AtRule, Rule }) {
    const extra = [];
    root.walkDecls('aspect-ratio', (decl) => {
      const m = /^\s*([\d.]+)\s*(?:\/\s*([\d.]+))?\s*$/.exec(decl.value);
      const rule = decl.parent;
      if (!m || rule.type !== 'rule' || rule.parent?.type !== 'root') return;
      const pct = ((Number(m[2] ?? 1) / Number(m[1])) * 100).toFixed(4);
      const sel = (pseudo) => rule.selectors.map((s) => s + pseudo).join(',');
      extra.push(
        new Rule({ selector: sel('::before') }).append({ prop: 'content', value: "''" }, { prop: 'float', value: 'left' }, { prop: 'padding-top', value: pct + '%' }),
        new Rule({ selector: sel('::after') }).append({ prop: 'content', value: "''" }, { prop: 'display', value: 'block' }, { prop: 'clear', value: 'both' }),
      );
    });
    if (extra.length) root.append(new AtRule({ name: 'supports', params: 'not (aspect-ratio: 1 / 1)' }).append(...extra));
  },
});
ratioFallback.postcss = true;

export default {
  plugins: [
    (await import('tailwindcss')).default,
    presetEnv({ browsers: ['chrome >= 53', 'safari >= 12', 'samsung >= 6'], stage: 2, features: { 'nesting-rules': false } }),
    ratioFallback(),
    oldEngineFixes(),
    (await import('autoprefixer')).default,
  ],
};
