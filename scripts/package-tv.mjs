#!/usr/bin/env node
/**
 * Builds the Smart TV apps from the web build (apps/web/dist):
 *   build/ZubroTV-Samsung.wgt  Samsung (Tizen 4+ … newest)
 *   build/ZubroTV-LG.ipk       LG (webOS)
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'apps/web/dist');
const build = join(root, 'build');
const version = /^\d+\.\d+\.\d+$/.test(process.env.APP_VERSION ?? '') ? process.env.APP_VERSION : null;
if (!existsSync(join(dist, 'index.html'))) throw new Error('build apps/web first');

for (const tv of ['tizen', 'webos']) {
  const out = join(build, tv);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(dist, out, { recursive: true });
  cpSync(join(root, 'apps/tv', tv), out, { recursive: true });
  cpSync(join(root, 'apps/tv/icon.png'), join(out, 'icon.png'));
}

if (version) {
  const cfg = join(build, 'tizen/config.xml');
  writeFileSync(cfg, readFileSync(cfg, 'utf8').replace(/(<widget[^>]*\sversion=")[^"]*"/, `$1${version}"`));
  const app = join(build, 'webos/appinfo.json');
  writeFileSync(app, JSON.stringify({ ...JSON.parse(readFileSync(app, 'utf8')), version }, null, 2));
}

rmSync(join(build, 'ZubroTV-Samsung.wgt'), { force: true });
execFileSync('zip', ['-q', '-r', '-9', join(build, 'ZubroTV-Samsung.wgt'), '.', '-x', '.*'], { cwd: join(build, 'tizen') });
console.log('✓ build/ZubroTV-Samsung.wgt');

try {
  rmSync(join(build, 'ipk'), { recursive: true, force: true });
  execFileSync('npx', ['--yes', '-p', '@webos-tools/cli@3', 'ares-package', '--no-minify', '-o', join(build, 'ipk'), join(build, 'webos')], { stdio: 'ignore' });
  const { readdirSync } = await import('node:fs');
  const ipk = readdirSync(join(build, 'ipk')).find((f) => f.endsWith('.ipk'));
  if (ipk) {
    cpSync(join(build, 'ipk', ipk), join(build, 'ZubroTV-LG.ipk'));
    console.log('✓ build/ZubroTV-LG.ipk');
  }
} catch {
  console.log('… skipped the LG .ipk (ares-package not available)');
}
