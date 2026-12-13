import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, "apps/web/public/icons");

const pine = [12, 107, 82, 255];
const paper = [243, 239, 230, 255];
const gold = [230, 197, 122, 255];

const glyph = {
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  J: ["00111", "00001", "00001", "00001", "10001", "10001", "01110"],
};

function crc32(buf) {
  let crc = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const start = y * (width * 4 + 1);
    raw[start] = 0;
    rgba.copy(raw, start + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function paint(size, inset) {
  const pixels = Buffer.alloc(size * size * 4);
  const scale = size / 32;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      const color = colorAt(Math.floor(x / scale), Math.floor(y / scale), inset);
      pixels.set(color, offset);
    }
  }
  return pixels;
}

function colorAt(x, y, inset) {
  if (inset && (x < 3 || y < 3 || x > 28 || y > 28)) return pine;
  const letters = [
    { glyph: glyph.G, x: 5, y: 9 },
    { glyph: glyph.J, x: 16, y: 9 },
  ];
  for (const letter of letters) {
    const row = letter.glyph[y - letter.y];
    if (row && row[x - letter.x] === "1") return paper;
  }
  if (y === 22 && x >= 7 && x <= 24) return gold;
  return pine;
}

mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, "icon-192.png"), png(192, 192, paint(192, false)));
writeFileSync(resolve(outDir, "icon-512.png"), png(512, 512, paint(512, false)));
writeFileSync(resolve(outDir, "icon-maskable-512.png"), png(512, 512, paint(512, true)));
console.log(`Wrote icons to ${outDir}`);
