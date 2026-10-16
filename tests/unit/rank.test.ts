// @dr DR-17, DR-20
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openFresh } from "../../src/cache/fresh.ts";
import { serializeFrame } from "../../src/core/frame.ts";
import { ulid } from "../../src/core/ids.ts";
import { setHomeOverride, type Paths } from "../../src/core/paths.ts";
import type { FM } from "../../src/core/schema.ts";
import { COLOUR, SEMANTIC, WEIGHTS, colourMatch, likeFrames, search, searchFrames } from "../../src/search/rank.ts";
import { storeVector } from "../../src/search/vectors.ts";
import { buildWhy } from "../../src/search/why.ts";
import { addFixture, hasMagick, hasVision } from "../enrich-helpers.ts";
import { sandbox, type Sandbox } from "../helpers.ts";

function pathsOf(sb: Sandbox): Paths {
  setHomeOverride(null);
  return { library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs };
}

let counter = 0;
function putFrame(sb: Sandbox, over: FM, body = ""): string {
  const n = counter++;
  const uid = ulid(1_760_100_000_000 + n);
  const title = String(over.title ?? `frame ${n}`);
  const fm: FM = {
    lightwell: 1,
    uid,
    title,
    title_by: "auto",
    type: "image",
    state: "fixed",
    captured_at: `2026-04-${String(1 + (n % 28)).padStart(2, "0")}T10:00:00+00:00`,
    captured_via: "import",
    cloud: "off",
    enrich: { version: 1, done: true, stages: {} },
    ...over,
  };
  mkdirSync(join(sb.home, "frames"), { recursive: true });
  writeFileSync(join(sb.home, "frames", `2026-04-${String(1 + (n % 28)).padStart(2, "0")}-f${n}.md`), serializeFrame(fm, body || `# ${title}\n`));
  return uid;
}

describe("colourMatch", () => {
  test("a palette near the named colour scores high, a far one low, rank weights area", () => {
    const near = colourMatch(["dusty rose"], ["#c58a90", "#ffffff"])!;
    expect(near.score).toBeGreaterThan(0.9);
    expect(near.best[0]!.hex).toBe("#c58a90");
    const far = colourMatch(["dusty rose"], ["#00c2ff", "#0e0b16"])!;
    expect(far.score).toBeLessThan(0.3);
    const second = colourMatch(["dusty rose"], ["#ffffff", "#c58a90"])!;
    expect(second.score).toBeCloseTo(near.score * COLOUR.areaRank[1]!, 1);
    expect(colourMatch([], ["#ffffff"])).toBeNull();
    expect(colourMatch(["dusty rose"], [])).toBeNull();
  });

  test("near means close: greys, tans and hot pink are not near dusty rose, a deeper rose is", () => {
    for (const hex of ["#a1a1a0", "#a89fa2", "#d9a066", "#ff3b6b", "#d6afa6"]) {
      expect(colourMatch(["dusty rose"], [hex])!.best[0]!.near, hex).toBe(false);
    }
    expect(colourMatch(["dusty rose"], ["#ac6671"])!.best[0]!.near).toBe(true);
    expect(colourMatch(["dusty rose"], ["#e5969c", "#ffffff"])!.best[0]!.near).toBe(true);
    // The claim cites the closest palette colour even when a larger area has a slightly higher score.
    expect(colourMatch(["dusty rose"], ["#ac6671", "#c0868b"])!.best[0]!.hex).toBe("#c0868b");
  });

  test("a grey palette colour scores nothing against a coloured name, but still matches a neutral name", () => {
    expect(colourMatch(["dusty rose"], ["#a89fa2"])!.score).toBe(0);
    expect(colourMatch(["white"], ["#fafafa"])!.best[0]!.near).toBe(true);
  });

  test("every query colour has to be present for a high mean", () => {
    const both = colourMatch(["dusty rose", "teal"], ["#c58a90", "#1f8a8a"])!;
    const one = colourMatch(["dusty rose", "teal"], ["#c58a90", "#ffffff"])!;
    expect(both.score).toBeGreaterThan(one.score + 0.2);
  });
});

describe("why lines", () => {
  test("at most 3 parts and 100 characters, in the PRD order", () => {
    const line = buildWhy({ words: ["dusk", "warm"], palette: ["dusty rose #c48a8f"], light: ["warm", "dusk"], ownerNote: true, used: 2, pinned: "dusk and grain", similar: true });
    expect(line).toBe('words: "dusk", "warm"; palette near dusty rose #c48a8f; light: warm, dusk');
    expect(buildWhy({ words: [], light: [], used: 2, ownerNote: true, pinned: "dusk and grain" })).toBe("owner note; used 2x; pinned: dusk and grain");
    expect(buildWhy({ words: [], light: [], used: 0, similar: true })).toBe("similar look");
    expect(buildWhy({ words: [], light: [], used: 0 })).toBe("weak match");
    expect(buildWhy({ words: ["x".repeat(60), "y".repeat(60)], light: [], used: 0 }).length).toBeLessThanOrEqual(100);
  });
});

describe("ranking over fixture images", () => {
  let sb: Sandbox;
  let paths: Paths;
  beforeAll(async () => {
    sb = sandbox();
    paths = pathsOf(sb);
    if (!hasMagick || !hasVision) return;
    for (const f of ["dusk-grain", "cool-clean", "rose-flat", "night", "bright-muted", "vivid"]) await addFixture(sb, `${f}.png`);
  }, 120_000);
  afterAll(() => sb.cleanup());

  const run = (q: string, extra = {}) => {
    const { db } = openFresh(paths);
    try {
      return searchFrames(db, paths, q, extra);
    } finally {
      db.close();
    }
  };

  test.skipIf(!hasMagick || !hasVision)("dusty rose card ranks rose-flat first and says why", () => {
    const r = run("dusty rose card");
    expect(r[0]!.title).toBe("rose flat");
    expect(r[0]!.why).toContain("palette near dusty rose");
    expect(r[0]!.why.length).toBeLessThanOrEqual(100);
    expect(r[0]!.score).toBeGreaterThan(r[1]!.score);
  });

  test.skipIf(!hasMagick || !hasVision)("warm dusk ranks dusk-grain first", () => {
    const r = run("warm dusk");
    expect(r[0]!.title).toBe("dusk grain");
    expect(r[0]!.why).toMatch(/words|light/);
  });

  test.skipIf(!hasMagick || !hasVision)("cool ranks cool-clean first", () => {
    expect(run("cool")[0]!.title).toBe("cool clean");
  });

  test.skipIf(!hasMagick || !hasVision)("the dials only reorder", () => {
    const warm = run("dusk", { temp: 0.9 });
    const cool = run("night", { temp: 0.1 });
    expect(warm[0]!.title).toBe("dusk grain");
    expect(cool[0]!.title).toBe("night");
    expect(run("", {}).length).toBe(0);
  });

  test.skipIf(!hasMagick || !hasVision)("every result carries a why of at most 100 characters", () => {
    for (const q of ["dusk", "rose", "warm", "vivid poster", "teal"]) for (const r of run(q)) expect(r.why.length).toBeLessThanOrEqual(100);
  });
});

describe("ranking components", () => {
  let sb: Sandbox;
  let paths: Paths;
  beforeAll(() => {
    sb = sandbox();
    paths = pathsOf(sb);
  });
  afterAll(() => sb.cleanup());

  test("a visual frame precedes a text frame of equal text score", () => {
    const common = { title: "quiet poster", note: "quiet poster idea", tags: ["quiet"] };
    const text = putFrame(sb, { ...common, type: "text" });
    const image = putFrame(sb, { ...common, type: "image" });
    const { db } = openFresh(paths);
    const r = searchFrames(db, paths, "quiet poster");
    db.close();
    expect(r.map((x) => x.uid)).toEqual([image, text]);
    expect(r[0]!.score - r[1]!.score).toBeCloseTo(0.02, 2);
  });

  test("absent components renormalise: a frame with only text evidence is scored on text and feedback", () => {
    putFrame(sb, { title: "sunset", type: "text", note: "sunset" });
    const { db } = openFresh(paths);
    const [hit] = searchFrames(db, paths, "sunset");
    db.close();
    expect(hit!.score).toBeCloseTo((WEIGHTS.text * 1 + WEIGHTS.feedback * 0.5) / (WEIGHTS.text + WEIGHTS.feedback), 2);
  });

  test("a frame with no palette is not punished for a colour query", () => {
    putFrame(sb, { title: "dusty rose card sketch", type: "text" });
    putFrame(sb, { title: "painting", type: "image", palette: ["#c58a90", "#ffffff"], palette_names: ["dusty rose", "white"] });
    const { db } = openFresh(paths);
    const r = searchFrames(db, paths, "dusty rose");
    db.close();
    expect(r.map((x) => x.title)).toContain("dusty rose card sketch");
    expect(r.map((x) => x.title)).toContain("painting");
    expect(r.find((x) => x.title === "painting")!.why).toContain("palette near dusty rose #c58a90");
  });

  test("a palette near the colour is enough to be found without any matching word", () => {
    putFrame(sb, { title: "untitled study", type: "image", palette: ["#1f8a8a", "#ffffff"], palette_names: ["teal", "white"] });
    const { db } = openFresh(paths);
    const hit = searchFrames(db, paths, "teal").find((x) => x.title === "untitled study");
    db.close();
    expect(hit).toBeTruthy();
  });

  test("semantic similarity breaks a tie between equal text matches", async () => {
    // Equal text matches order newest first, so the frame that should win on meaning is the older one.
    const b = putFrame(sb, { title: "moodboard beta", type: "image", note: "moodboard" });
    const a = putFrame(sb, { title: "moodboard alpha", type: "image", note: "moodboard" });
    const { db } = openFresh(paths);
    const q = new Float32Array(512).fill(0);
    q[0] = 1;
    const close = new Float32Array(512).fill(0);
    close[0] = 1;
    const far = new Float32Array(512).fill(0);
    far[1] = 1;
    storeVector(db, a, "text", "t", far);
    storeVector(db, b, "text", "t", close);
    const without = searchFrames(db, paths, "moodboard");
    const withVec = await search(db, paths, "moodboard", { queryVec: q });
    db.close();
    expect(without[0]!.uid).toBe(a);
    expect(withVec[0]!.uid).toBe(b);
    expect(withVec[0]!.score).toBeGreaterThan(withVec[1]!.score);
    expect(SEMANTIC.lo).toBeLessThan(SEMANTIC.hi);
  });

  test("look-alikes are nearest first and never include the frame itself", () => {
    const a = putFrame(sb, { title: "look a", type: "image" });
    const b = putFrame(sb, { title: "look b", type: "image" });
    const c = putFrame(sb, { title: "look c", type: "image" });
    const { db } = openFresh(paths);
    const v = (x: number) => Float32Array.from({ length: 8 }, (_, i) => (i === 0 ? x : 0));
    storeVector(db, a, "image", "i", v(0));
    storeVector(db, b, "image", "i", v(1));
    storeVector(db, c, "image", "i", v(5));
    const r = likeFrames(db, paths, a, 5);
    db.close();
    expect(r.map((x) => x.uid)).toEqual([b, c]);
    expect(r[0]!.why).toBe("similar look");
    expect(r[0]!.score).toBeGreaterThan(r[1]!.score);
  });

  test("pinned groups and the owner's note show up in why", () => {
    const uid = putFrame(sb, { title: "fox page", type: "image", note: "grain and dusk light", strips: ["dusk-and-grain"], mood: ["dusk", "warm"] });
    mkdirSync(join(sb.home, "strips"), { recursive: true });
    writeFileSync(
      join(sb.home, "strips", "dusk-and-grain.md"),
      "---\nlightwell: 1\nslug: dusk-and-grain\ntitle: \"dusk and grain\"\npinned: true\norder: 0\nby: owner\nfixer: null\ncreated_at: 2026-04-01T10:00:00+00:00\n---\n",
    );
    const { db } = openFresh(paths);
    const hit = searchFrames(db, paths, "grain light").find((x) => x.uid === uid);
    db.close();
    expect(hit).toBeTruthy();
    expect(hit!.why).toContain("owner note");
    expect(hit!.why.split("; ").length).toBeLessThanOrEqual(3);
  });
});
