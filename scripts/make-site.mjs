/**
 * Builds site/public for Vercel & static hosting:
 *   /                         download & showcase page (site/static)
 *   /app/…                    the web app = auto-update bundle for PC & Web
 *   /app/version.json         version + SHA-256 of every file
 *   /app/bundle.zip           same bundle for Android live updates (built in pure Node — works on Windows, Linux & Vercel!)
 */
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'site/public');
const web = join(root, 'apps/web/dist');
const version = process.env.APP_VERSION || '1.0.0';
if (!existsSync(join(web, 'index.html'))) throw new Error('build apps/web first');

const MIN_HUB = 2;
const MIN_NATIVE = 2;
const HUB_LEVEL = 5;
const ANDROID_LEVEL = 10;

rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'site/static'), out, { recursive: true });
cpSync(web, join(out, 'app'), { recursive: true });

const walk = (d) =>
  readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

const files = walk(join(out, 'app'))
  .map((f) => ({
    p: relative(join(out, 'app'), f).split('\\').join('/'),
    h: createHash('sha256').update(readFileSync(f)).digest('hex'),
  }))
  .filter((f) => !f.p.startsWith('.') && f.p !== 'bundle.zip' && f.p !== 'version.json');

// Pure Node.js ZIP builder (zero reliance on external `zip` binary on Vercel or Windows!)
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(baseDir, relFiles) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const rel of relFiles) {
    const raw = readFileSync(join(baseDir, rel));
    const comp = deflateRawSync(raw, { level: 9 });
    const nameBuf = Buffer.from(rel, 'utf8');
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localChunks.push(local, comp);
    centralChunks.push(central);
    offset += local.length + comp.length;
  }

  const centralSize = centralChunks.reduce((a, b) => a + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(relFiles.length, 8);
  eocd.writeUInt16LE(relFiles.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}

writeFileSync(
  join(out, 'app/bundle.zip'),
  buildZip(
    join(out, 'app'),
    files.map((f) => f.p),
  ),
);

const SITE = 'https://zubro-tv.vercel.app';
writeFileSync(
  join(out, 'app/version.json'),
  JSON.stringify({
    version,
    minHub: MIN_HUB,
    minNative: MIN_NATIVE,
    hub: { level: HUB_LEVEL, url: `${SITE}/#windows` },
    android: { level: ANDROID_LEVEL, url: `${SITE}/download/ZubroTV-Android.apk` },
    files,
  }),
);
console.log(`ZUBRO TV site ready: ${files.length} files, version ${version}`);
