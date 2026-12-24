// Generates desktop/icon.ico (multi-size PNG-in-ICO) matching the TV-OS hexagonal emblem.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [256, 64, 48, 32, 16];

// 7 hexagons matching index.html favicon geometry (centered in 0..100 coordinates)
const HEX_CENTERS = [
  [50, 50],
  [50, 19.86],
  [50, 80.14],
  [23.9, 34.93],
  [76.1, 34.93],
  [23.9, 65.07],
  [76.1, 65.07],
];
const HEX_RADIUS = 14.5;

function inRegularHexagon(px, py, cx, cy, r) {
  const dx = Math.abs(px - cx);
  const dy = Math.abs(py - cy);
  if (dx > r || dy > (r * Math.sqrt(3)) / 2) return false;
  return dx + dy / Math.sqrt(3) <= r;
}

function squircleSignedDist(nx, ny) {
  // Superellipse radius in [-1, 1] space (power 4.2 for Apple-style rounded square)
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  return Math.pow(Math.pow(ax, 4.2) + Math.pow(ay, 4.2), 1 / 4.2) - 0.92;
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function renderPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const sd = squircleSignedDist(nx, ny);
      const pxOff = rowOff + 1 + x * 4;

      if (sd > 0.025) {
        raw[pxOff] = 0;
        raw[pxOff + 1] = 0;
        raw[pxOff + 2] = 0;
        raw[pxOff + 3] = 0;
        continue;
      }

      const bgAlpha = sd <= 0 ? 1 : Math.max(0, 1 - sd / 0.025);
      // Dark OLED background with subtle top sheen
      const tBg = (y + 0.5) / size;
      let r = 18 + (1 - tBg) * 14;
      let g = 18 + (1 - tBg) * 12;
      let b = 24 + (1 - tBg) * 16;

      // Inner glass border highlight
      if (sd > -0.05 && sd <= 0) {
        const rim = (sd + 0.05) / 0.05;
        r += rim * 48;
        g += rim * 48;
        b += rim * 56;
      }

      // Map pixel into 0..100 icon artwork space with margin
      const u = ((x + 0.5) / size - 0.14) / 0.72 * 100;
      const v = ((y + 0.5) / size - 0.14) / 0.72 * 100;
      let insideHex = false;
      for (const [cx, cy] of HEX_CENTERS) {
        if (inRegularHexagon(u, v, cx, cy, HEX_RADIUS)) {
          insideHex = true;
          break;
        }
      }

      if (insideHex) {
        const gt = Math.max(0, Math.min(1, v / 100));
        r = 249 * (1 - gt) + 179 * gt;
        g = 84 * (1 - gt) + 62 * gt;
        b = 130 * (1 - gt) + 96 * gt;
      }

      raw[pxOff] = Math.min(255, Math.round(r));
      raw[pxOff + 1] = Math.min(255, Math.round(g));
      raw[pxOff + 2] = Math.min(255, Math.round(b));
      raw[pxOff + 3] = Math.min(255, Math.round(bgAlpha * 255));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildIco(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: ICO
  header.writeUInt16LE(pngEntries.length, 4);

  let offset = 6 + pngEntries.length * 16;
  const dirEntries = [];
  for (const { size, buf } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // palette
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bit count
    entry.writeUInt32LE(buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += buf.length;
    dirEntries.push(entry);
  }
  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.buf)]);
}

const outPath = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), 'icon.ico');
const entries = SIZES.map((size) => ({ size, buf: renderPng(size) }));
fs.writeFileSync(outPath, buildIco(entries));
console.log(`Generated ${outPath} (${entries.length} sizes)`);
