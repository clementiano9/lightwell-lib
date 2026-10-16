import type { PatchData } from "../src/core/patch.ts";
import type { SheetFrame, SheetInput } from "../src/digest/sheet.ts";

export const GOLDEN_LIB = "/Users/demo/Taste";

const frame = (n: number, over: Partial<SheetFrame>): SheetFrame => ({
  uid: `01K6GZ4Q8V3M2N4P5R6S7T8V9${n}`,
  title: `Frame ${n}`,
  type: "screenshot",
  mood: ["dusk", "warm"],
  palette: ["#2a1f2e", "#d9a066", "#f2d9b8", "#c48a8f"],
  why: 'words: "warm", "landing"',
  path: `${GOLDEN_LIB}/frames/2026-07-0${n}-frame-${n}.md`,
  image: `${GOLDEN_LIB}/assets/2026-07-0${n}-frame-${n}/thumb.jpg`,
  score: 0.8 - n / 20,
  ...over,
});

export const GOLDEN_PATCH: PatchData = {
  palette: ["#2a1f2e", "#d9a066", "#f2d9b8", "#c48a8f", "#ffffff", "#1c1c1c"],
  mood: ["dusk", "grain", "quiet", "muted"],
  type: "one bold grotesque wordmark; white heavy sans",
  avoid: "saturated purple gradient (Anchor Home)",
  from: "pinned strips and frames marked used; updated 2026-10-01",
};

// Five frames that exercise every rule: ellipsis, separators in a title, a missing image, a pinned-group why, a long mood.
export const GOLDEN_INPUT: SheetInput = {
  sheetId: "s-20261001-093015-k3m7",
  taskHead: "design a warm landing page hero for the beat tape",
  library: GOLDEN_LIB,
  patch: GOLDEN_PATCH,
  frames: [
    frame(1, { title: "The Little Fox tips", mood: ["grainy", "dusk", "warm"], why: 'words: "warm", "landing"; owner note' }),
    frame(2, { title: "Cosmos onboarding: quiet white ground with one bold wordmark and nothing else on the screen at all", type: "page", mood: ["clean", "bright", "soft", "extra"], palette: ["#ffffff", "#1c1c1c", "#cfe3f0", "#5a7fa0", "#999999"], why: "pinned: dusk and grain; used 2x" }),
    frame(3, { title: "Pantone | Studio <home>", mood: [], image: null, why: "general taste" }),
    frame(4, { title: "WLPPR volcan", type: "image", palette: ["#0e0b16"], why: 'words: "hero"' }),
    frame(5, { title: "Anchor Home", mood: ["vivid", "bright"], palette: [], why: "similar look" }),
  ],
};
