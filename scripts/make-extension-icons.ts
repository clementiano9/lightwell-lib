// Draws the toolbar icons (base, kept, failed) as PNGs without any image library. Run: bun scripts/make-extension-icons.ts
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

type RGB = [number, number, number];
const PAPER: RGB = [0xf1, 0xe6, 0xdf];
const INK: RGB = [0x2c, 0x26, 0x24];
const LIVE: RGB = [0x3b, 0x56, 0x75];
const FAILED: RGB = [0x8a, 0x3b, 0x2f];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function png(size: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      raw.set([r, g, b, a], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", new Uint8Array())]);
}

type Variant = "base" | "kept" | "failed";

// Shapes in unit coordinates (0..1): a paper tile, a ring (the well), and one mark inside it per variant.
function sample(v: Variant, u: number, w: number): { color: RGB; a: number } {
  const inTile = (() => {
    const r = 0.2;
    const dx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0);
    const dy = Math.max(Math.abs(w - 0.5) - (0.5 - r), 0);
    return dx * dx + dy * dy <= r * r;
  })();
  if (!inTile) return { color: PAPER, a: 0 };
  const d = Math.hypot(u - 0.5, w - 0.5);
  const ringColor = v === "failed" ? FAILED : INK;
  if (d >= 0.27 && d <= 0.37) return { color: ringColor, a: 1 };
  if (v === "kept" && d <= 0.13) return { color: LIVE, a: 1 };
  if (v === "failed" && Math.abs(w - 0.5) <= 0.035 && Math.abs(u - 0.5) <= 0.14) return { color: FAILED, a: 1 };
  return { color: PAPER, a: 1 };
}

function icon(v: Variant, size: number): Buffer {
  const ss = 4;
  return png(size, (x, y) => {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < ss; sy++) {
      for (let sx = 0; sx < ss; sx++) {
        const s = sample(v, (x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size);
        r += s.color[0] * s.a;
        g += s.color[1] * s.a;
        b += s.color[2] * s.a;
        a += s.a;
      }
    }
    const n = ss * ss;
    return a === 0 ? [0, 0, 0, 0] : [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round((a / n) * 255)];
  });
}

const out = resolve(import.meta.dir, "..", "extension", "icons");
mkdirSync(out, { recursive: true });
for (const v of ["base", "kept", "failed"] as const) {
  for (const size of [16, 32, 48, 128]) writeFileSync(join(out, `${v}-${size}.png`), icon(v, size));
}
console.log(`icons written to ${out}`);
