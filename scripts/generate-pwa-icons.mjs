/**
 * Generate the PWA icons (PNG) without external image libraries.
 *
 * Design: dark night sky with a glowing green/cyan auroral oval, a violet
 * inner diffuse ring and a warm site marker (matching the oval chart).
 * All icons are full-bleed; the maskable variant keeps the motif inside the
 * central 80 % safe zone.
 *
 * Run:  node scripts/generate-pwa-icons.mjs [output-dir]
 * Out:  public/icons/{icon-192,icon-512,icon-maskable-512,apple-touch-icon,icon-32}.png
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = process.argv[2] ? resolve(process.argv[2]) : join(SCRIPT_DIR, "..", "public", "icons");

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a, b, t) => {
  const k = clamp(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const over = (dst, src, alpha) => [
  dst[0] + (src[0] - dst[0]) * alpha,
  dst[1] + (src[1] - dst[1]) * alpha,
  dst[2] + (src[2] - dst[2]) * alpha,
];
const addGlow = (dst, color, amount) => [
  dst[0] + color[0] * amount,
  dst[1] + color[1] * amount,
  dst[2] + color[2] * amount,
];

function ellipseRing(col, x, y, scale, { a, b, rotDeg, halfWidth, glowSigma, glowAmount, colorA, colorB, centerY }) {
  const rot = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const lx = x * cos + (y - centerY * scale) * sin;
  const ly = -x * sin + (y - centerY * scale) * cos;
  const e = Math.hypot(lx / a, ly / b);
  if (e < 0.35) return col;
  const g = Math.hypot(lx / (a * a), ly / (b * b)) / e;
  const dScaled = ((e - 1) / g) * scale;
  const core = 1 - smooth(halfWidth * 0.62, halfWidth * 1.08, Math.abs(dScaled));
  const halo = Math.exp(-(dScaled * dScaled) / (2 * glowSigma * glowSigma));
  const base = mix(colorA, colorB, clamp(0.5 + lx / (a * 2.2)));
  let out = addGlow(col, base, halo * glowAmount);
  if (core > 0) out = over(out, mix(base, [225, 255, 245], 0.18), core);
  return out;
}

function sample(x, y, motifScale) {
  // Deep night-sky background with a soft glow behind the oval.
  const r = Math.hypot(x * 0.92, (y + 0.1) * 0.92);
  const bgT = Math.pow(clamp(1 - r / 1.25), 1.5);
  let col = mix([8, 12, 25], [19, 32, 62], bgT * 0.95);
  const haze = Math.exp(-Math.pow((y - 0.42) / 0.33, 2)) * clamp(1 - Math.abs(x) * 0.8);
  col = addGlow(col, [24, 62, 74], haze * 0.22);

  const S = motifScale;
  const cy = 0.015;

  // Inner violet/blue ring (diffuse oval).
  col = ellipseRing(col, x, y, S, {
    a: 0.455,
    b: 0.25,
    rotDeg: -19,
    halfWidth: 0.023,
    glowSigma: 0.07,
    glowAmount: 0.42,
    colorA: [157, 132, 255],
    colorB: [110, 168, 255],
    centerY: cy,
  });
  // Outer aurora ring (green to cyan).
  col = ellipseRing(col, x, y, S, {
    a: 0.615,
    b: 0.355,
    rotDeg: -19,
    halfWidth: 0.042,
    glowSigma: 0.105,
    glowAmount: 0.52,
    colorA: [74, 226, 166],
    colorB: [92, 186, 255],
    centerY: cy,
  });

  // Small stars inside the safe zone.
  const stars = [
    [-0.68, 0.36, 0.022, 0.55],
    [0.62, -0.4, 0.018, 0.5],
    [-0.28, -0.6, 0.014, 0.45],
    [0.2, 0.58, 0.013, 0.35],
  ];
  for (const [sx, sy, rad, alpha] of stars) {
    const d = Math.hypot(x - sx * S, y - sy * S);
    const core = 1 - smooth(rad * S * 0.4, rad * S * 1.7, d);
    if (core > 0) col = over(col, [200, 220, 255], core * alpha);
  }

  // Warm site marker on the outer ring (lower right), like the oval chart.
  const theta = (34 * Math.PI) / 180;
  const rot = (-19 * Math.PI) / 180;
  const plx = 0.615 * Math.cos(theta);
  const ply = 0.355 * Math.sin(theta);
  const wx = plx * Math.cos(rot) - ply * Math.sin(rot);
  const wy = plx * Math.sin(rot) + ply * Math.cos(rot);
  const mx = wx * S;
  const my = (wy + cy) * S;
  const md = Math.hypot(x - mx, y - my);
  const markerGlow = Math.exp(-(md * md) / (2 * Math.pow(0.12 * S, 2)));
  col = addGlow(col, [255, 190, 90], markerGlow * 0.42);
  const markerR = 0.06 * S;
  const markerCore = 1 - smooth(markerR * 0.72, markerR * 1.06, md);
  if (markerCore > 0) col = over(col, [255, 214, 120], markerCore);
  const centerDot = 1 - smooth(markerR * 0.28, markerR * 0.55, md);
  if (centerDot > 0) col = over(col, [255, 241, 200], centerDot * 0.85);

  return col;
}

function crc32(buf) {
  let c;
  if (!crc32.table) {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    crc32.table = table;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = crc32.table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function render(size, motifScale, ss = 4) {
  const rgba = Buffer.alloc(size * size * 4);
  const inv = 1 / size;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = (px + (sx + 0.5) / ss) * inv * 2 - 1;
          const y = (py + (sy + 0.5) / ss) * inv * 2 - 1;
          const c = sample(x, y, motifScale);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      }
      const n = ss * ss;
      const o = (py * size + px) * 4;
      rgba[o] = Math.round(clamp(r / n, 0, 255));
      rgba[o + 1] = Math.round(clamp(g / n, 0, 255));
      rgba[o + 2] = Math.round(clamp(b / n, 0, 255));
      rgba[o + 3] = 255;
    }
  }
  return encodePng(size, size, rgba);
}

mkdirSync(OUT_DIR, { recursive: true });
const outputs = [
  ["icon-192.png", 192, 0.72],
  ["icon-512.png", 512, 0.72],
  ["icon-maskable-512.png", 512, 0.56],
  ["apple-touch-icon.png", 180, 0.72],
  ["icon-32.png", 32, 0.74],
];
for (const [name, size, scale] of outputs) {
  const ss = size <= 32 ? 8 : 4;
  const png = render(size, scale, ss);
  writeFileSync(join(OUT_DIR, name), png);
  console.log(name, `${png.length} bytes`);
}
