import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

function makePng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const s = size;
  for (let y = 0; y < s; y++) {
    const row = y * (s * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < s; x++) {
      const idx = row + 1 + x * 4;
      // Rounded square background (#0f1923) with subtle coral/cyan V emblem
      const nx = x / s;
      const ny = y / s;
      let r = 15, g = 25, b = 35, a = 255;

      // Subtle diagonal gloss
      if (nx + ny < 0.75) { r = 20; g = 33; b = 46; }

      // Coral border glow
      if (nx < 0.04 || nx > 0.96 || ny < 0.04 || ny > 0.96) { r = 34; g = 49; b = 65; }

      // Left arm of V
      const inLeft = pointInTri(nx, ny, 0.16, 0.22, 0.34, 0.22, 0.50, 0.80) || pointInTri(nx, ny, 0.34, 0.22, 0.50, 0.58, 0.50, 0.80);
      // Right arm of V
      const inRight = pointInTri(nx, ny, 0.66, 0.22, 0.84, 0.22, 0.50, 0.80) || pointInTri(nx, ny, 0.66, 0.22, 0.50, 0.58, 0.50, 0.80);
      // Cyan inner diamond wedge
      const inCyan = pointInTri(nx, ny, 0.40, 0.22, 0.60, 0.22, 0.50, 0.46);

      if (inLeft || inRight) { r = 255; g = 70; b = 85; }
      if (inCyan) { r = 45; g = 226; b = 230; }

      raw[idx] = r; raw[idx + 1] = g; raw[idx + 2] = b; raw[idx + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(s, 0); ihdr.writeUInt32BE(s, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeIcoFromPng(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0; entry[3] = 0;
  entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, pngBuf]);
}

const root = 'C:/Users/DELL/.gemini/antigravity/scratch/valence';
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.mkdirSync(path.join(root, 'public'), { recursive: true });

const png512 = makePng(512);
const png256 = makePng(256);
const png192 = makePng(192);
fs.writeFileSync(path.join(root, 'build', 'icon.png'), png512);
fs.writeFileSync(path.join(root, 'build', 'icon.ico'), makeIcoFromPng(png256, 256));
fs.writeFileSync(path.join(root, 'public', 'icon-512.png'), png512);
fs.writeFileSync(path.join(root, 'public', 'icon-192.png'), png192);
console.log('Generated icons: build/icon.png, build/icon.ico, public/icon-192.png, public/icon-512.png');
