#!/usr/bin/env node
// Regenerate the app icons from tools/icon-master-512.png (design-lint T3, conv-411).
//   node tools/icons.js          write site/icon-*.png + apple-touch-icon.png
//   node tools/icons.js --check  exit 1 if any written icon differs from what this script makes
// Rules: artwork on a black square, centred; regular icons ~66% wide; maskable icons keep the whole
// artwork inside the W3C maskable safe zone (circle of radius 40% of the size, see maskable.app).
// Pure Node (zlib only): a stranger rebuilds the icons with no image tool installed.
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.join(__dirname, "..");
const MASTER = path.join(__dirname, "icon-master-512.png");
const BG = [0x0a, 0x0a, 0x0b];

function decode(buf) {
  let p = 8, w = 0, h = 0, ct = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); if (data[8] !== 8 || data[12]) throw new Error("8-bit non-interlaced only"); ct = data[9]; }
    if (type === "IDAT") idat.push(data);
    p += 12 + len;
  }
  const bpp = { 2: 3, 6: 4 }[ct];
  if (!bpp) throw new Error("RGB/RGBA only");
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(w * h * 3);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pr = () => { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
      line[i] = (line[i] + [0, a, b, (a + b) >> 1, f === 4 ? pr() : 0][f]) & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = line[x * bpp + k];
    prev = line;
  }
  return { w, h, px: out };
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const t = Buffer.from(type, "ascii"), len = Buffer.alloc(4), sum = Buffer.alloc(4);
  len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, sum]);
}
function encode(w, h, px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// Bounding box of the artwork: every pixel visibly lighter than the background.
function artBox(img) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const o = (y * img.w + x) * 3;
    if (Math.max(...[0, 1, 2].map((k) => Math.abs(img.px[o + k] - BG[k]))) > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Area-average resample of the artwork box into a size×size black square, artwork `cover` wide, centred (raw RGB).
function render(img, box, size, cover) {
  const scale = Math.min((size * cover) / box.w, (size * cover) / box.h);
  const dw = box.w * scale, dh = box.h * scale, dx = (size - dw) / 2, dy = (size - dh) / 2;
  const out = Buffer.alloc(size * size * 3), S = 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const acc = [0, 0, 0];
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const u = (x + (sx + 0.5) / S - dx) / scale, v = (y + (sy + 0.5) / S - dy) / scale;
      const inside = u >= 0 && v >= 0 && u < box.w && v < box.h;
      const o = inside ? ((box.y0 + Math.floor(v)) * img.w + box.x0 + Math.floor(u)) * 3 : -1;
      for (let k = 0; k < 3; k++) acc[k] += inside ? img.px[o + k] : BG[k];
    }
    for (let k = 0; k < 3; k++) out[(y * size + x) * 3 + k] = Math.round(acc[k] / (S * S));
  }
  return out;
}

// Maskable: the artwork box's half-diagonal must sit inside the safe-zone circle (radius 0.40·size); 0.37 leaves margin.
const maskCover = (box) => (2 * 0.37) / Math.hypot(1, Math.min(box.w, box.h) / Math.max(box.w, box.h));

const img = decode(fs.readFileSync(MASTER));
const box = artBox(img);
const TARGETS = [
  ["site/icon-512.png", 512, 0.66],
  ["site/icon-192.png", 192, 0.66],
  ["site/apple-touch-icon.png", 180, 0.66],
  ["site/icon-maskable-512.png", 512, maskCover(box)],
  ["site/icon-maskable-192.png", 192, maskCover(box)],
];
const check = process.argv.includes("--check");
let drift = 0;
for (const [rel, size, cover] of TARGETS) {
  const px = render(img, box, size, cover), file = path.join(ROOT, rel);
  // --check compares decoded pixels, not file bytes: zlib builds (local Node vs CI Node) compress differently
  if (check) { let got = null; try { got = decode(fs.readFileSync(file)); } catch (e) { /* missing or unreadable */ } if (!got || got.w !== size || got.h !== size || !got.px.equals(px)) { drift++; console.log("DRIFT " + rel); } }
  else { fs.writeFileSync(file, encode(size, size, px)); console.log("wrote " + rel + " (" + size + "px, artwork " + Math.round(cover * 100) + "%)"); }
}
if (check) { console.log(drift ? "icons DRIFT — run node tools/icons.js" : "icons OK"); process.exit(drift ? 1 : 0); }
