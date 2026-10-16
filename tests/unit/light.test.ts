// @dr DR-16
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { colourStats, computeLight, grainOf, moodFor, THRESHOLDS, type Light } from "../../src/enrich/light.ts";
import { parseHistogram, parsePnm, pickPalette } from "../../src/enrich/stages/palette.ts";
import { deltaE2000, hexToLab, nearestName, rgbToLab } from "../../src/search/color.ts";
import { validateFrame } from "../../src/core/schema.ts";
import { addFixture, getFrame, hasMagick } from "../enrich-helpers.ts";
import { mulberry32, sandbox, type Sandbox } from "../helpers.ts";

const flat = (r: number, g: number, b: number, n = 64) => Uint8Array.from({ length: n * 3 }, (_, i) => [r, g, b][i % 3]!);
const light = (over: Partial<Light>): Light => ({ temperature: 0.5, brightness: 0.6, grain: 0.3, saturation: 0.5, ...over });

describe("colour maths", () => {
  test("white and black in CIELAB", () => {
    const [lw, aw, bw] = rgbToLab(255, 255, 255);
    expect(lw).toBeCloseTo(100, 1);
    expect(Math.abs(aw)).toBeLessThan(0.01);
    expect(Math.abs(bw)).toBeLessThan(0.01);
    expect(rgbToLab(0, 0, 0)[0]).toBeCloseTo(0, 3);
  });

  test("CIEDE2000 matches the published reference pairs", () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(deltaE2000([50, 3.1571, -77.2803], [50, 0, -82.7485])).toBeCloseTo(2.8615, 3);
    expect(deltaE2000([60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387])).toBeCloseTo(1.2644, 3);
  });

  test("palette names are the nearest designer name", () => {
    expect(nearestName("#c58a90")).toBe("dusty rose");
    expect(nearestName("#ffffff")).toBe("white");
    expect(nearestName("#d49a52")).toBe("ochre");
    expect(deltaE2000(hexToLab("#c0868b"), hexToLab("#c0868b"))).toBe(0);
  });
});

describe("light values", () => {
  test("a neutral grey is neither warm nor cool, even with a little JPEG chroma noise", () => {
    expect(colourStats(flat(128, 128, 128)).temperature).toBeCloseTo(0.5, 2);
    const noisy = flat(128, 128, 128);
    noisy[0] = 130;
    noisy[4] = 126;
    expect(colourStats(noisy).temperature).toBeGreaterThan(0.45);
    expect(colourStats(noisy).temperature).toBeLessThan(0.55);
  });

  test("orange reads warm and bright blue reads cool", () => {
    expect(colourStats(flat(230, 150, 60)).temperature).toBeGreaterThan(0.9);
    expect(colourStats(flat(60, 120, 230)).temperature).toBeLessThan(0.1);
  });

  test("brightness and saturation follow lightness and chroma", () => {
    expect(colourStats(flat(255, 255, 255)).brightness).toBeGreaterThan(0.99);
    expect(colourStats(flat(0, 0, 0)).brightness).toBeLessThan(0.01);
    expect(colourStats(flat(255, 0, 80)).saturation).toBeGreaterThan(0.55);
    expect(colourStats(flat(120, 120, 120)).saturation).toBeLessThan(0.01);
  });

  test("grain: flat and gradient images are clean, seeded noise is grainy, text-like edges are ignored", () => {
    const w = 128;
    const h = 128;
    const grey = (f: (x: number, y: number) => number) => {
      const d = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = Math.max(0, Math.min(255, Math.round(f(x, y))));
      return d;
    };
    expect(grainOf(grey(() => 90), w, h)).toBe(0);
    expect(grainOf(grey((x) => x * 2), w, h)).toBeLessThan(0.1);
    const rnd = mulberry32(7);
    expect(grainOf(grey(() => 128 + (rnd() - 0.5) * 60), w, h)).toBeGreaterThan(0.45);
    // A few bright strokes on a flat ground sit in a minority of tiles.
    expect(grainOf(grey((x, y) => (y > 20 && y < 24 && x < 60 ? 255 : 40)), w, h)).toBeLessThan(0.1);
    expect(grainOf(new Uint8Array(100), 10, 10)).toBe(0);
  });

  test("grain: crisp UI strokes, hard-edged shapes and a dither-free ramp are not grain; noise on a smooth ground is", () => {
    const w = 200;
    const h = 320;
    const img = (f: (x: number, y: number) => number) => {
      const d = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = Math.max(0, Math.min(255, Math.round(f(x, y))));
      return d;
    };
    // Thick text-like bars every 9 px: a whole-image noise estimate reads this as busy, a smooth-tile one finds nothing to judge.
    const ui = img((x, y) => (y % 9 < 4 && x > 20 && x < 20 + ((y * 37) % 150) ? 60 : 235));
    expect(grainOf(ui, w, h)).toBeLessThan(0.1);
    const dots = img((x, y) => ((Math.floor(x / 6) + Math.floor(y / 6) * 3) % 5 === 0 ? 40 : 200));
    expect(grainOf(dots, w, h)).toBeLessThan(0.1);
    const rnd = mulberry32(11);
    const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 6;
    expect(grainOf(img((_x, y) => 90 + y * 0.1 + gauss()), w, h)).toBeGreaterThan(THRESHOLDS.grainy);
    // The same noise under a UI that covers most of the picture is not a film cast.
    expect(grainOf(img((x, y) => (y % 9 < 5 ? 40 : 220) + (x < 20 ? gauss() : 0)), w, h)).toBeLessThan(0.1);
  });

  test("temperature fades when only a small part of the picture has colour", () => {
    const n = 400;
    const page = (coloured: number) => {
      const d = flat(250, 250, 250, n);
      for (let i = 0; i < coloured; i++) [d[i * 3], d[i * 3 + 1], d[i * 3 + 2]] = [230, 150, 60];
      return d;
    };
    expect(colourStats(page(n)).temperature).toBeGreaterThan(0.9);
    expect(colourStats(page(Math.round(n * 0.5))).temperature).toBeGreaterThan(THRESHOLDS.warm);
    const small = colourStats(page(Math.round(n * 0.05))).temperature;
    expect(small).toBeLessThan(THRESHOLDS.warm);
    expect(small).toBeGreaterThan(0.5);
  });

  test("computeLight rounds to two decimals inside 0..1", () => {
    const l = computeLight(flat(217, 160, 102), { data: new Uint8Array(32 * 32).fill(120), w: 32, h: 32 });
    for (const v of Object.values(l)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(Math.round(v * 100) / 100).toBe(v);
    }
  });
});

describe("mood words", () => {
  test("each rule fires on its own range", () => {
    const t = THRESHOLDS;
    expect(moodFor(light({ grain: t.grainy }))).toContain("grainy");
    expect(moodFor(light({ brightness: t.night - 0.01 }))).toContain("night");
    expect(moodFor(light({ brightness: 0.4, temperature: 0.56 }))).toContain("dusk");
    expect(moodFor(light({ temperature: t.warm }))).toContain("warm");
    expect(moodFor(light({ temperature: t.cool }))).toContain("cool");
    expect(moodFor(light({ saturation: 0.1 }))).toContain("muted");
    expect(moodFor(light({ saturation: 0.9 }))).toContain("vivid");
    expect(moodFor(light({ brightness: 0.9 }))).toContain("bright");
    expect(moodFor(light({ brightness: 0.6, saturation: 0.2 }))).toContain("soft");
    expect(moodFor(light({ grain: 0 }))).toContain("clean");
  });

  test("the first three matches in priority order are kept", () => {
    const m = moodFor(light({ grain: 0.9, brightness: 0.4, temperature: 0.9, saturation: 0.1 }));
    expect(m).toEqual(["grainy", "dusk", "warm"]);
  });

  test("fewer than two words are topped up with a brightness word and a saturation word", () => {
    expect(moodFor(light({}))).toEqual(["soft", "rich"]);
    expect(moodFor(light({ brightness: 0.3 }))).toEqual(["dim", "rich"]);
    expect(moodFor(light({ brightness: 0.75, saturation: 0.3 })).length).toBeGreaterThanOrEqual(2);
    for (const l of [light({}), light({ brightness: 0.3, saturation: 0.4 }), light({ brightness: 0.95, saturation: 0.45, grain: 0.2 })]) {
      const m = moodFor(l);
      expect(m.length).toBeGreaterThanOrEqual(2);
      expect(m.length).toBeLessThanOrEqual(3);
      expect(new Set(m).size).toBe(m.length);
    }
  });
});

describe("magick output parsing", () => {
  test("PNM headers with comments and histogram lines", () => {
    const body = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const pnm = new Uint8Array([...new TextEncoder().encode("P6\n# Lavc comment\n2 1\n255\n"), ...body]);
    const r = parsePnm(pnm);
    expect([r.w, r.h]).toEqual([2, 1]);
    expect(Array.from(r.data)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(() => parsePnm(new TextEncoder().encode("P6\n2 1\n255\n12"))).toThrow();
    const rows = parseHistogram("   100: (219,160,102) #DBA066 srgb(219,160,102)\n  900: (255,255,255) #FFFFFF white\n");
    expect(rows).toEqual([{ hex: "#ffffff", count: 900 }, { hex: "#dba066", count: 100 }]);
  });

  test("near-identical quantiser variants merge and tiny slivers drop", () => {
    const palette = pickPalette([
      { hex: "#c58a90", count: 500 },
      { hex: "#c58b91", count: 200 },
      { hex: "#c6898f", count: 100 },
      { hex: "#ffffff", count: 195 },
      { hex: "#101010", count: 5 },
    ]);
    expect(palette).toEqual(["#c58a90", "#ffffff"]);
    expect(pickPalette([{ hex: "#0e0b16", count: 10 }])).toEqual(["#0e0b16"]);
  });
});

describe("fixture images", () => {
  let sb: Sandbox;
  const frames: Record<string, any> = {};
  beforeAll(async () => {
    sb = sandbox();
    if (!hasMagick) return;
    for (const name of ["dusk-grain", "cool-clean", "rose-flat", "night", "bright-muted", "vivid", "clean-ui", "flat-vector"]) {
      const a = await addFixture(sb, `${name}.png`);
      frames[name] = await getFrame(sb, a.uid);
    }
  }, 120_000);
  afterAll(() => sb.cleanup());

  test.skipIf(!hasMagick)("the asserted table", () => {
    const table: Record<string, { includes: string[]; excludes: string[] }> = {
      "dusk-grain": { includes: ["warm", "dusk", "grainy"], excludes: ["cool"] },
      "cool-clean": { includes: ["cool"], excludes: ["warm", "grainy"] },
      "rose-flat": { includes: ["warm"], excludes: ["grainy"] },
      night: { includes: ["night"], excludes: ["bright"] },
      "bright-muted": { includes: ["bright"], excludes: ["grainy", "vivid"] },
      vivid: { includes: ["vivid"], excludes: ["muted"] },
      "clean-ui": { includes: [], excludes: ["grainy"] },
      "flat-vector": { includes: [], excludes: ["grainy"] },
    };
    for (const [name, want] of Object.entries(table)) {
      const fm = frames[name];
      expect(validateFrame(fm)).toEqual([]);
      expect(fm.mood.length).toBeGreaterThanOrEqual(2);
      expect(fm.mood.length).toBeLessThanOrEqual(3);
      for (const w of want.includes) expect(fm.mood, `${name} mood`).toContain(w);
      for (const w of want.excludes) expect(fm.mood, `${name} mood`).not.toContain(w);
    }
  });

  test.skipIf(!hasMagick)("a crisp UI screenshot and flat vector art are not grainy, film-like noise is", () => {
    expect(frames["clean-ui"].light.grain).toBeLessThan(THRESHOLDS.clean);
    expect(frames["flat-vector"].light.grain).toBeLessThan(THRESHOLDS.clean);
    expect(frames["dusk-grain"].light.grain).toBeGreaterThanOrEqual(THRESHOLDS.grainy);
  });

  test.skipIf(!hasMagick)("dusk-grain is warm and far grainier than cool-clean; rose-flat names dusty rose", () => {
    expect(frames["dusk-grain"].light.temperature).toBeGreaterThan(0.6);
    expect(frames["dusk-grain"].light.grain).toBeGreaterThan(frames["cool-clean"].light.grain + 0.3);
    expect(frames["rose-flat"].palette_names).toContain("dusty rose");
    for (const fm of Object.values(frames)) {
      expect(fm.palette.length).toBeGreaterThanOrEqual(1);
      expect(fm.palette.length).toBeLessThanOrEqual(6);
      expect(fm.palette_names.length).toBeGreaterThanOrEqual(1);
    }
  });
});
