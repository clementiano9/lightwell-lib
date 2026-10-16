import { deltaE2000, hexToLab, paletteNames } from "../../search/color.ts";
import { Skip, thumbPath, type StageDef } from "../context.ts";
import { computeLight, moodFor } from "../light.ts";
import { requireTool, run, text } from "../tools.ts";

export interface Raster {
  w: number;
  h: number;
  data: Uint8Array;
}

// Reads a binary PNM (P5 grey or P6 colour, maxval 255) as written by `magick ... pgm:-` / `ppm:-`.
export function parsePnm(buf: Uint8Array): Raster {
  let at = 0;
  const token = (): string => {
    for (;;) {
      while (at < buf.length && /\s/.test(String.fromCharCode(buf[at]!))) at++;
      if (buf[at] !== 0x23) break;
      while (at < buf.length && buf[at] !== 0x0a) at++;
    }
    let s = "";
    while (at < buf.length && !/\s/.test(String.fromCharCode(buf[at]!))) s += String.fromCharCode(buf[at++]!);
    return s;
  };
  const magic = token();
  const w = Number(token());
  const h = Number(token());
  const max = Number(token());
  at++;
  const channels = magic === "P6" ? 3 : magic === "P5" ? 1 : 0;
  if (!channels || !w || !h || max !== 255) throw new Error("bad-pnm");
  const data = buf.subarray(at, at + w * h * channels);
  if (data.length < w * h * channels) throw new Error("short-pnm");
  return { w, h, data };
}

// `histogram:info:` lines look like `  1234: (219,160,102) #DBA066 srgb(219,160,102)`.
export function parseHistogram(out: string): Array<{ hex: string; count: number }> {
  const rows: Array<{ hex: string; count: number }> = [];
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+):\s*\([^)]*\)\s+(#[0-9A-Fa-f]{6})/.exec(line);
    if (m) rows.push({ hex: m[2]!.toLowerCase(), count: Number(m[1]) });
  }
  return rows.sort((a, b) => b.count - a.count || (a.hex < b.hex ? -1 : 1));
}

// Quantisers split one flat colour into several JPEG-noise variants; colours closer than this merge into the larger one.
const MERGE_DELTA_E = 8;
const MIN_SHARE = 0.01;

export function pickPalette(rows: Array<{ hex: string; count: number }>): string[] {
  const merged: Array<{ hex: string; count: number }> = [];
  for (const r of rows) {
    const near = merged.find((m) => deltaE2000(hexToLab(m.hex), hexToLab(r.hex)) < MERGE_DELTA_E);
    if (near) near.count += r.count;
    else merged.push({ ...r });
  }
  merged.sort((a, b) => b.count - a.count || (a.hex < b.hex ? -1 : 1));
  const total = merged.reduce((n, r) => n + r.count, 0) || 1;
  const kept = merged.filter((r, i) => i === 0 || r.count / total >= MIN_SHARE);
  return kept.slice(0, 6).map((r) => r.hex);
}

export const palette: StageDef = {
  name: "palette",
  timeoutMs: 10_000,
  uses: ["thumb"],
  async run(ctx) {
    const thumb = thumbPath(ctx);
    if (!thumb) throw new Skip("no-image");
    const magick = requireTool("magick", ctx.env);
    const opts = { timeoutMs: 10_000, env: ctx.env };
    const [rgb, gray, hist] = await Promise.all([
      run([magick, thumb, "-strip", "-resize", "128x128>", "-depth", "8", "ppm:-"], opts),
      run([magick, thumb, "-strip", "-resize", "512x512>", "-colorspace", "Gray", "-depth", "8", "pgm:-"], opts),
      run([magick, thumb, "-resize", "128x128>", "-colors", "6", "-depth", "8", "-format", "%c", "histogram:info:-"], opts),
    ]);
    for (const r of [rgb, gray, hist]) if (r.code !== 0) throw new Error(r.timedOut ? "timeout" : `magick-exit-${r.code}`);
    const colour = parsePnm(rgb.stdout);
    const grey = parsePnm(gray.stdout);
    const hexes = pickPalette(parseHistogram(text(hist)));
    if (hexes.length === 0) throw new Error("no-palette");
    const light = computeLight(colour.data, grey);
    return {
      status: "ok",
      patch: { palette: hexes, palette_names: paletteNames(hexes), light, mood: moodFor(light) },
    };
  },
};
