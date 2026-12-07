#!/usr/bin/env node
/**
 * Pure-Node PNG & Windows Multi-Size ICO generator for ZUBRO TV:
 * - Rounded-squircle anti-aliased ZUBRO TV desktop icon (.ico: 256, 128, 64, 48, 32, 16)
 * - Web / PWA icons (192x192, 512x512, favicon.ico)
 * - Android & Smart TV icons, splashes & Android TV Leanback banner
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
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
    raw[rowOff] = 0;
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
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function buildIco(sizes, drawFn) {
  const pngs = sizes.map((s) => ({ size: s, buf: encodePng(s, s, drawFn) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);

  const entries = Buffer.alloc(16 * pngs.length);
  let offset = 6 + 16 * pngs.length;
  pngs.forEach((p, i) => {
    const off = i * 16;
    entries[off] = p.size >= 256 ? 0 : p.size;
    entries[off + 1] = p.size >= 256 ? 0 : p.size;
    entries[off + 2] = 0;
    entries[off + 3] = 0;
    entries.writeUInt16LE(1, off + 4);
    entries.writeUInt16LE(32, off + 6);
    entries.writeUInt32LE(p.buf.length, off + 8);
    entries.writeUInt32LE(offset, off + 12);
    offset += p.buf.length;
  });
  return Buffer.concat([header, entries, ...pngs.map((p) => p.buf)]);
}

// Signed distance to a rounded box centered at (0.5, 0.5) with half-size hs and corner radius rad
function sdRoundBox(nx, ny, hs, rad) {
  const dx = Math.abs(nx - 0.5) - (hs - rad);
  const dy = Math.abs(ny - 0.5) - (hs - rad);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - rad;
}

function brandGrad(nx, ny) {
  const t = Math.min(1, Math.max(0, (nx * 0.65 + ny * 0.35 - 0.15) / 0.7));
  if (t < 0.55) {
    const k = t / 0.55;
    return [
      Math.round(34 * (1 - k) + 6 * k),
      Math.round(197 * (1 - k) + 182 * k),
      Math.round(94 * (1 - k) + 212 * k),
    ];
  }
  const k = (t - 0.55) / 0.45;
  return [
    Math.round(6 * (1 - k) + 245 * k),
    Math.round(182 * (1 - k) + 158 * k),
    Math.round(212 * (1 - k) + 11 * k),
  ];
}

function insideZ(nx, ny) {
  // Bold Z matching site/static/icon.svg proportions
  const topBar = nx >= 0.24 && nx <= 0.74 && ny >= 0.28 && ny <= 0.38;
  const botBar = nx >= 0.24 && nx <= 0.74 && ny >= 0.62 && ny <= 0.72;
  const t = (ny - 0.35) / (0.65 - 0.35);
  const cx = 0.68 - t * 0.36;
  const diag = nx >= 0.24 && nx <= 0.74 && ny >= 0.35 && ny <= 0.65 && Math.abs(nx - cx) <= 0.082;
  return topBar || botBar || diag;
}

function insidePlayTri(nx, ny) {
  // Subtle crisp white play triangle on right middle (x: 0.68..0.79, y: 0.445..0.555)
  if (nx < 0.68 || nx > 0.785) return false;
  const prog = (nx - 0.68) / (0.785 - 0.68);
  const halfH = 0.055 * (1 - prog);
  return Math.abs(ny - 0.5) <= halfH;
}

// 4x supersampled anti-aliased renderer for ultra-crisp desktop & PWA icons
function drawRoundedBrandIcon(x, y, w, h, rounded = true, transparentOnly = false) {
  const samples = w <= 64 ? 4 : 2;
  let rSum = 0, gSum = 0, bSum = 0, aSum = 0;

  for (let sy = 0; sy < samples; sy++) {
    for (let sx = 0; sx < samples; sx++) {
      const nx = (x + (sx + 0.5) / samples) / w;
      const ny = (y + (sy + 0.5) / samples) / h;

      if (transparentOnly) {
        if (insideZ(nx, ny)) {
          const [cr, cg, cb] = brandGrad(nx, ny);
          rSum += cr; gSum += cg; bSum += cb; aSum += 255;
        } else if (insidePlayTri(nx, ny)) {
          rSum += 255; gSum += 255; bSum += 255; aSum += 255;
        } else if (Math.hypot(nx - 0.76, ny - 0.25) <= 0.033) {
          rSum += 244; gSum += 63; bSum += 94; aSum += 255;
        }
        continue;
      }

      if (rounded) {
        const dOuter = sdRoundBox(nx, ny, 0.47, 0.21);
        if (dOuter > 0) continue; // transparent outside squircle
      }

      // Background dark obsidian gradient (#09131c -> #07070c)
      let pr = Math.round(9 * (1 - ny) + 7 * ny);
      let pg = Math.round(19 * (1 - nx * 0.6) + 8 * (nx * 0.6));
      let pb = Math.round(28 * (1 - ny) + 12 * ny);

      // Glowing rounded border ring (matching site/static/icon.svg rect x=28..484)
      const dRing = Math.abs(sdRoundBox(nx, ny, 0.435, 0.18));
      if (dRing <= 0.016) {
        const [br, bg, bb] = brandGrad(nx, ny);
        pr = Math.round(pr * 0.15 + br * 0.85);
        pg = Math.round(pg * 0.15 + bg * 0.85);
        pb = Math.round(pb * 0.15 + bb * 0.85);
      }

      // Main Z emblem
      if (insideZ(nx, ny)) {
        [pr, pg, pb] = brandGrad(nx, ny);
      } else if (insidePlayTri(nx, ny)) {
        pr = 255; pg = 255; pb = 255;
      } else if (Math.hypot(nx - 0.76, ny - 0.25) <= 0.033) {
        // Live red indicator dot
        pr = 244; pg = 63; pb = 94;
      }

      rSum += pr; gSum += pg; bSum += pb; aSum += 255;
    }
  }

  const total = samples * samples;
  if (aSum === 0) return [0, 0, 0, 0];
  const cov = aSum / (total * 255);
  return [
    Math.round(rSum / (aSum / 255)),
    Math.round(gSum / (aSum / 255)),
    Math.round(bSum / (aSum / 255)),
    Math.round(cov * 255),
  ];
}

mkdirSync(join(root, 'apps/hub/assets'), { recursive: true });
mkdirSync(join(root, 'apps/web/public'), { recursive: true });

// 1. Windows Desktop Multi-Resolution .ico (256, 128, 64, 48, 32, 16) + Web favicon.ico
const winIco = buildIco([256, 128, 64, 48, 32, 16], (x, y, w, h) => drawRoundedBrandIcon(x, y, w, h, true, false));
writeFileSync(join(root, 'apps/hub/assets/zubrotv.ico'), winIco);
writeFileSync(join(root, 'apps/web/public/favicon.ico'), buildIco([64, 32, 16], (x, y, w, h) => drawRoundedBrandIcon(x, y, w, h, true, false)));

// 2. PWA / Taskbar / Smart TV Browser Home-Screen PNGs
writeFileSync(join(root, 'apps/web/public/icon-192.png'), encodePng(192, 192, (x, y, w, h) => drawRoundedBrandIcon(x, y, w, h, true, false)));
writeFileSync(join(root, 'apps/web/public/icon-512.png'), encodePng(512, 512, (x, y, w, h) => drawRoundedBrandIcon(x, y, w, h, true, false)));

// 3. Android / Smart TV Capacitor Assets
writeFileSync(join(root, 'apps/web/assets/icon-only.png'), encodePng(512, 512, (x, y, w, h) => drawRoundedBrandIcon(x, y, w, h, false, false)));
writeFileSync(join(root, 'apps/web/assets/icon-foreground.png'), encodePng(512, 512, (x, y, w, h) => drawRoundedBrandIcon(x, y, w, h, false, true)));
writeFileSync(join(root, 'apps/web/assets/icon-background.png'), encodePng(512, 512, () => [7, 10, 16, 255]));
writeFileSync(join(root, 'apps/tv/icon.png'), encodePng(512, 512, (x, y, w, h) => drawRoundedBrandIcon(x, y, w, h, false, false)));

// 4. Android TV Banner (320x180)
const bannerPng = encodePng(320, 180, (x, y, w, h) => {
  if (y < 5) return [34, 197, 94, 255];
  const bx = (x - 95) / 130;
  const by = (y - 25) / 130;
  if (bx >= 0 && bx <= 1 && by >= 0 && by <= 1) {
    return drawRoundedBrandIcon(bx * 130, by * 130, 130, 130, true, false);
  }
  return [7, 10, 16, 255];
});
writeFileSync(join(root, 'apps/web/android-extras/banner.png'), bannerPng);
writeFileSync(join(root, 'apps/web/android/app/src/main/res/drawable-xhdpi/banner.png'), bannerPng);

console.log('✓ Generated ZUBRO TV Windows .ico, PWA PNGs, and TV assets');
