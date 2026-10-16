import colourNames from "./colornames.json";

export type Lab = readonly [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

// sRGB (0..255) to CIELAB under D65.
export function rgbToLab(r: number, g: number, b: number): Lab {
  const lr = toLinear(r / 255);
  const lg = toLinear(g / 255);
  const lb = toLinear(b / 255);
  const x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047;
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb;
  const z = (0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const labCache = new Map<string, Lab>();
export function hexToLab(hex: string): Lab {
  const key = hex.toLowerCase();
  let lab = labCache.get(key);
  if (!lab) {
    lab = rgbToLab(...hexToRgb(key));
    labCache.set(key, lab);
  }
  return lab;
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

// CIEDE2000 (Sharma, Wu, Dalal 2005).
export function deltaE2000(a: Lab, b: Lab): number {
  const [L1, a1, b1] = a;
  const [L2, a2, b2] = b;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1;
  const ap2 = (1 + G) * a2;
  const Cp1 = Math.hypot(ap1, b1);
  const Cp2 = Math.hypot(ap2, b2);
  const hp = (y: number, x: number) => (x === 0 && y === 0 ? 0 : (deg(Math.atan2(y, x)) + 360) % 360);
  const hp1 = hp(b1, ap1);
  const hp2 = hp(b2, ap2);
  const dLp = L2 - L1;
  const dCp = Cp2 - Cp1;
  let dhp = 0;
  if (Cp1 * Cp2 !== 0) {
    dhp = hp2 - hp1;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(rad(dhp / 2));
  const Lbar = (L1 + L2) / 2;
  const Cpbar = (Cp1 + Cp2) / 2;
  let hpbar = hp1 + hp2;
  if (Cp1 * Cp2 !== 0) {
    if (Math.abs(hp1 - hp2) > 180) hpbar += hp1 + hp2 < 360 ? 360 : -360;
    hpbar /= 2;
  }
  const T = 1 - 0.17 * Math.cos(rad(hpbar - 30)) + 0.24 * Math.cos(rad(2 * hpbar)) + 0.32 * Math.cos(rad(3 * hpbar + 6)) - 0.2 * Math.cos(rad(4 * hpbar - 63));
  const dTheta = 30 * Math.exp(-(((hpbar - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cpbar ** 7 / (Cpbar ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbar - 50) ** 2) / Math.sqrt(20 + (Lbar - 50) ** 2);
  const Sc = 1 + 0.045 * Cpbar;
  const Sh = 1 + 0.015 * Cpbar * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

const NAMES: Array<{ name: string; hex: string; lab: Lab }> = Object.entries(colourNames as Record<string, string>).map(([name, hex]) => ({
  name,
  hex,
  lab: hexToLab(hex),
}));

export function colourHex(name: string): string | null {
  return (colourNames as Record<string, string>)[name] ?? null;
}

// "gray" and "grey" share a hex; the first name listed wins so output is stable.
export function nearestName(hex: string): string {
  const lab = hexToLab(hex);
  let best = NAMES[0]!;
  let bestD = Infinity;
  for (const n of NAMES) {
    const d = deltaE2000(lab, n.lab);
    if (d < bestD - 1e-9) {
      bestD = d;
      best = n;
    }
  }
  return best.name;
}

export function paletteNames(palette: readonly string[]): string[] {
  const out: string[] = [];
  for (const hex of palette) {
    const n = nearestName(hex);
    if (!out.includes(n)) out.push(n);
  }
  return out;
}
