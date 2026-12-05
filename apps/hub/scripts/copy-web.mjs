import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
const src = new URL('../../web/dist', import.meta.url);
const dst = new URL('../dist/web', import.meta.url);
if (!existsSync(src)) {
  console.error('Build the web app first: npm run build -w apps/web');
  process.exit(1);
}
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
writeFileSync(new URL('../dist/web/.version', import.meta.url), process.env.APP_VERSION || 'dev');
console.log('web app copied into hub/dist/web');
