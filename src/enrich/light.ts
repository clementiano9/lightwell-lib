import { rgbToLab } from "../search/color.ts";

// PRD 5.11. The numbers below are the only knobs that seed tuning (M1-T13) may move.
export const THRESHOLDS = {
  // Median residual std (grey levels) over smooth tiles that makes grain 1.
  grainScale: 3,
  // A tile is smooth when its sixteen 4x4 block means differ by less than this, so edges, text and photo detail are not judged.
  grainFlat: 24,
  // Residual kurtosis above this means a few strong outliers (hairlines, patterns), not noise.
  grainKurtosis: 5,
  grainMinStd: 0.5,
  // Share of tiles that must be smooth before grain is judged at all.
  grainMinTiles: 0.1,
  // Pixels with CIELAB chroma at or above this are colour; temperature gets its full weight when this share of the image is colour.
  colourChroma: 10,
  colourShare: 0.35,
  // Mean chroma below this counts as neutral: JPEG noise on a black-and-white screenshot must not read as a warm or cool cast.
  chromaFloor: 1,
  grainy: 0.45,
  night: 0.2,
  duskMin: 0.2,
  duskMax: 0.5,
  duskTemp: 0.55,
  warm: 0.6,
  cool: 0.4,
  muted: 0.2,
  vivid: 0.55,
  bright: 0.8,
  softMin: 0.5,
  softMax: 0.8,
  softSat: 0.3,
  clean: 0.1,
  dim: 0.35,
  light: 0.7,
  plainMuted: 0.35,
} as const;

export interface Light {
  temperature: number;
  brightness: number;
  grain: number;
  saturation: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round2 = (v: number) => Math.round(clamp01(v) * 100) / 100;

// Mean lightness, chroma-weighted warm/cool balance and mean chroma over an RGB buffer.
export function colourStats(rgb: Uint8Array): { temperature: number; brightness: number; saturation: number } {
  const n = Math.floor(rgb.length / 3);
  if (n === 0) return { temperature: 0.5, brightness: 0, saturation: 0 };
  let sumL = 0;
  let sumC = 0;
  let warm = 0;
  let cool = 0;
  let coloured = 0;
  const cache = new Map<number, [number, number, number]>();
  for (let i = 0; i < n; i++) {
    const key = (rgb[i * 3]! << 16) | (rgb[i * 3 + 1]! << 8) | rgb[i * 3 + 2]!;
    let lab = cache.get(key);
    if (!lab) {
      const t = rgbToLab(rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!);
      lab = [t[0], t[1], t[2]];
      cache.set(key, lab);
    }
    const [L, a, b] = lab;
    const C = Math.hypot(a, b);
    sumL += L;
    sumC += C;
    if (C >= THRESHOLDS.colourChroma) coloured++;
    if (C > 0) {
      const h = (Math.atan2(b, a) * 180) / Math.PI;
      if (h >= -30 && h <= 100) warm += C;
      else if (h >= 150 || h <= -60) cool += C;
    }
  }
  // A white page with one orange card or a few photos has a warm cast only in the card, so the cast fades with the share of colour.
  const weight = Math.min(1, coloured / n / THRESHOLDS.colourShare);
  return {
    brightness: sumL / n / 100,
    saturation: sumC / n / 60,
    temperature: 0.5 + (0.5 * weight * (warm - cool)) / (sumC + n * THRESHOLDS.chromaFloor),
  };
}

function sort2(a: Int32Array, i: number, j: number): void {
  if (a[i]! > a[j]!) {
    const t = a[i]!;
    a[i] = a[j]!;
    a[j] = t;
  }
}

const win = new Int32Array(9);
function median9(): number {
  const p = win;
  sort2(p, 1, 2); sort2(p, 4, 5); sort2(p, 7, 8);
  sort2(p, 0, 1); sort2(p, 3, 4); sort2(p, 6, 7);
  sort2(p, 1, 2); sort2(p, 4, 5); sort2(p, 7, 8);
  sort2(p, 0, 3); sort2(p, 5, 8); sort2(p, 4, 7);
  sort2(p, 3, 6); sort2(p, 1, 4); sort2(p, 2, 5);
  sort2(p, 4, 7); sort2(p, 4, 2); sort2(p, 6, 4);
  sort2(p, 4, 2);
  return p[4]!;
}

const TILE = 16;
const blocks = new Float64Array(16);

// Film-like grain is noise on smooth ground. Only tiles without an edge or texture are judged (block means close
// together), a tile whose residual against the 3x3 median is a few strong outliers is not noise, and the result is the
// median over tiles of the residual standard deviation. Clean UI, text and flat vector art come out as 0.
export function grainOf(gray: Uint8Array, w: number, h: number): number {
  if (w < TILE || h < TILE) return 0;
  const t = THRESHOLDS;
  const med = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(w - 1, x + 1);
      let k = 0;
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) win[k++] = gray[yy * w + xx]!;
      while (k < 9) win[k++] = gray[y * w + x]!;
      med[y * w + x] = median9();
    }
  }
  const stds: number[] = [];
  let tiles = 0;
  for (let ty = 0; ty + TILE <= h; ty += TILE) {
    for (let tx = 0; tx + TILE <= w; tx += TILE) {
      tiles++;
      blocks.fill(0);
      let s = 0;
      let s2 = 0;
      let s4 = 0;
      for (let y = ty; y < ty + TILE; y++) {
        for (let x = tx; x < tx + TILE; x++) {
          const i = y * w + x;
          const r = gray[i]! - med[i]!;
          s += r;
          s2 += r * r;
          s4 += r * r * r * r;
          blocks[((y - ty) >> 2) * 4 + ((x - tx) >> 2)]! += gray[i]!;
        }
      }
      if ((Math.max(...blocks) - Math.min(...blocks)) / 16 > t.grainFlat) continue;
      const m2 = s2 / 256;
      const std = Math.sqrt(Math.max(0, m2 - (s / 256) ** 2));
      const kurtosis = m2 > 0 ? s4 / 256 / (m2 * m2) : 0;
      stds.push(std >= t.grainMinStd && kurtosis > t.grainKurtosis ? 0 : std);
    }
  }
  if (stds.length === 0 || stds.length < tiles * t.grainMinTiles) return 0;
  stds.sort((a, b) => a - b);
  const mid = stds.length >> 1;
  const median = stds.length % 2 ? stds[mid]! : (stds[mid - 1]! + stds[mid]!) / 2;
  return median / t.grainScale;
}

export function computeLight(rgb: Uint8Array, gray: { data: Uint8Array; w: number; h: number }): Light {
  const c = colourStats(rgb);
  return {
    temperature: round2(c.temperature),
    brightness: round2(c.brightness),
    grain: round2(grainOf(gray.data, gray.w, gray.h)),
    saturation: round2(c.saturation),
  };
}

// At most 3 words, first matches in the PRD order; fewer than 2 are topped up with a brightness then a saturation word.
export function moodFor(l: Light): string[] {
  const t = THRESHOLDS;
  const rules: Array<[string, boolean]> = [
    ["grainy", l.grain >= t.grainy],
    ["night", l.brightness < t.night],
    ["dusk", l.brightness >= t.duskMin && l.brightness < t.duskMax && l.temperature >= t.duskTemp],
    ["warm", l.temperature >= t.warm],
    ["cool", l.temperature <= t.cool],
    ["muted", l.saturation < t.muted],
    ["vivid", l.saturation > t.vivid],
    ["bright", l.brightness > t.bright],
    ["soft", l.brightness >= t.softMin && l.brightness <= t.softMax && l.saturation < t.softSat],
    ["clean", l.grain <= t.clean],
  ];
  const mood = rules.filter(([, ok]) => ok).map(([w]) => w).slice(0, 3);
  const add = (w: string) => {
    if (mood.length < 2 && !mood.includes(w)) mood.push(w);
  };
  add(l.brightness < t.dim ? "dim" : l.brightness > t.light ? "light" : "soft");
  add(l.saturation < t.plainMuted ? "muted" : "rich");
  return mood;
}
