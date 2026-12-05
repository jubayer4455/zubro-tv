#!/usr/bin/env node
/**
 * Pure-Node PNG generator for ZUBRO TV custom brand icons, splashes & Android TV banner.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));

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
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function encodePng(w, h, drawPixel) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const rowOff = y * (1 + w * 4);
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = drawPixel(x, y, w, h);
      const p = rowOff + 1 + x * 4;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

function insideZ(nx, ny) {
  // Normalized coordinates in [0, 1] for crisp bold Z + play triangle + live dot
  const topBar = nx >= 0.25 && nx <= 0.75 && ny >= 0.27 && ny <= 0.37;
  const botBar = nx >= 0.25 && nx <= 0.75 && ny >= 0.63 && ny <= 0.73;
  // Diagonal from (0.75, 0.37) to (0.25, 0.63)
  const t = (ny - 0.34) / (0.66 - 0.34);
  const cx = 0.70 - t * 0.40;
  const diag = ny >= 0.34 && ny <= 0.66 && Math.abs(nx - cx) <= 0.085;
  return topBar || botBar || diag;
}

function drawZubroIcon(x, y, w, h, transparentBg = false) {
  const nx = x / w;
  const ny = y / h;
  if (insideZ(nx, ny)) {
    const r = Math.round(34 * (1 - nx) + 6 * nx);
    const g = Math.round(197 * (1 - ny * 0.3) + 182 * (ny * 0.3));
    const b = Math.round(94 * (1 - nx) + 212 * nx);
    return [r, g, b, 255];
  }
  // Live red dot top-right
  const dx = nx - 0.77;
  const dy = ny - 0.23;
  if (dx * dx + dy * dy <= 0.0014) return [244, 63, 94, 255];
  if (transparentBg) return [0, 0, 0, 0];
  return [9, 14, 24, 255];
}

// 1. App Icons (1024x1024)
writeFileSync(join(root, 'apps/web/assets/icon-only.png'), encodePng(1024, 1024, (x, y, w, h) => drawZubroIcon(x, y, w, h, false)));
writeFileSync(join(root, 'apps/web/assets/icon-foreground.png'), encodePng(1024, 1024, (x, y, w, h) => drawZubroIcon(x, y, w, h, true)));
writeFileSync(join(root, 'apps/web/assets/icon-background.png'), encodePng(1024, 1024, () => [7, 7, 12, 255]));
writeFileSync(join(root, 'apps/tv/icon.png'), encodePng(512, 512, (x, y, w, h) => drawZubroIcon(x, y, w, h, false)));

// 2. Splash Screens (1280x1280 fast & crisp for @capacitor/assets)
const splashPng = encodePng(2732, 2732, (x, y, w, h) => {
  const bx = (x - w * 0.36) / (w * 0.28);
  const by = (y - h * 0.36) / (h * 0.28);
  if (bx >= 0 && bx <= 1 && by >= 0 && by <= 1) return drawZubroIcon(bx * 1000, by * 1000, 1000, 1000, false);
  return [7, 7, 10, 255];
});
writeFileSync(join(root, 'apps/web/assets/splash.png'), splashPng);
writeFileSync(join(root, 'apps/web/assets/splash-dark.png'), splashPng);

// 3. Android TV Banner (320x180)
const bannerPng = encodePng(320, 180, (x, y, w, h) => {
  if (y < 5) return [34, 197, 94, 255];
  const bx = (x - 85) / 150;
  const by = (y - 15) / 150;
  if (bx >= 0 && bx <= 1 && by >= 0 && by <= 1 && insideZ(bx, by)) {
    return [6, 182, 212, 255];
  }
  return [9, 13, 24, 255];
});
writeFileSync(join(root, 'apps/web/android-extras/banner.png'), bannerPng);
writeFileSync(join(root, 'apps/web/android/app/src/main/res/drawable-xhdpi/banner.png'), bannerPng);
writeFileSync(join(root, 'docs/brand/logo-wordmark.png'), bannerPng);
console.log('✓ Generated all custom ZUBRO TV PNG brand assets');
