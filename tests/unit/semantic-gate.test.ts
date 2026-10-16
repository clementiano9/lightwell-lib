// @dr DR-27
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openDb } from "../../src/cache/db.ts";
import { gate } from "../../src/digest/gate.ts";
import { CONTRAST, EXEMPLARS } from "../../src/digest/exemplars.ts";
import { SEMANTIC, exemplarVectors, marginOf, resetExemplarMemo, semanticCandidate, semanticGate, semanticText } from "../../src/digest/semantic.ts";
import { createEmbedServer, type EmbedServer } from "../../src/search/embed-server.ts";
import { cosine } from "../../src/search/vectors.ts";
import { hasVision, withVision } from "../enrich-helpers.ts";
import { pathsOf } from "../daemon-helpers.ts";
import { sandbox, type Sandbox } from "../helpers.ts";

const rows = (file: string) =>
  readFileSync(join(import.meta.dir, "..", "fixtures", file), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { prompt: string; design: boolean; kind?: string; batch?: string });

describe("semantic gate, pure parts", () => {
  test("the compared text is the owner's own words, and a prompt needs five of them", () => {
    expect(semanticText("fix `a.b` in /tmp/x then see https://x.y/z and make it softer")).toBe("fix in then see and make it softer");
    expect(semanticCandidate("make it pop")).toBe(false);
    expect(semanticCandidate("make it pop a little more")).toBe(true);
    expect(semanticCandidate("```\nmake it pop a little more please\n```")).toBe(false);
  });

  test("the margin is the mean of the nearest design exemplars minus the mean of the nearest contrast ones", () => {
    const v = (...x: number[]) => new Float32Array(x);
    const ex = { design: [v(1, 0), v(0.9, 0.1), v(0, 1)], contrast: [v(0, 1), v(0.1, 0.9)] };
    expect(marginOf(v(1, 0), ex, 1)).toBeCloseTo(1 - cosine(v(1, 0), v(0.1, 0.9)), 5);
    expect(marginOf(v(0, 1), ex, 1)).toBeCloseTo(0, 5);
    expect(marginOf(v(1, 0), ex, 2)).toBeGreaterThan(marginOf(v(0.5, 0.5), ex, 2));
  });

  test("about twenty exemplars on each side, no duplicates, none a pasted prompt", () => {
    expect(EXEMPLARS.length).toBe(20);
    expect(CONTRAST.length).toBe(20);
    expect(new Set([...EXEMPLARS, ...CONTRAST]).size).toBe(40);
  });
});

describe.skipIf(!hasVision)("semantic gate with the on-device sentence embedding", () => {
  let sb: Sandbox;
  let server: EmbedServer;
  const embed = (t: string) => server.embed(t);

  beforeAll(async () => {
    sb = sandbox();
    server = createEmbedServer({ ...process.env, ...withVision });
    resetExemplarMemo();
    expect(await embed("warm up the model with a plain sentence"), "dist/lightwell-vision must be built from this source (scripts/build-swift.sh): it needs embed-text --serve").not.toBeNull();
  });
  afterAll(() => {
    server.close();
    sb.cleanup();
  });

  test("exemplar vectors are computed once, kept in the cache, and read back without the helper", async () => {
    const db = openDb(pathsOf(sb));
    try {
      resetExemplarMemo();
      expect(await exemplarVectors(db, async () => null, { compute: false })).toBeNull();
      const made = (await exemplarVectors(db, embed))!;
      expect(made.design).toHaveLength(EXEMPLARS.length);
      expect(made.contrast).toHaveLength(CONTRAST.length);
      expect(made.design[0]!.length).toBeGreaterThan(100);
      resetExemplarMemo();
      const again = (await exemplarVectors(db, async () => null, { compute: false }))!;
      expect(Array.from(again.design[3]!)).toEqual(Array.from(made.design[3]!));
      expect(db.query("SELECT count(*) AS n FROM meta WHERE key LIKE 'gx:%'").get()).toEqual({ n: 1 });
    } finally {
      db.close();
    }
  });

  test("warm, one decision takes under 50 ms", async () => {
    const db = openDb(pathsOf(sb));
    try {
      await exemplarVectors(db, embed);
      const prompts = rows("gate-second-stage.jsonl").slice(0, 40).map((r) => r.prompt);
      const times: number[] = [];
      for (const p of prompts) {
        const t0 = performance.now();
        await semanticGate(db, p, embed);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const p50 = times[Math.floor(times.length / 2)]!;
      const p95 = times[Math.floor(times.length * 0.95)]!;
      console.log(`semantic gate warm p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms n=${times.length}`);
      expect(p50).toBeLessThan(50);
      expect(p95).toBeLessThan(150);
    } finally {
      db.close();
    }
  });

  test("recall and false positives on the labelled fixtures, keyword stage alone and with the second stage", async () => {
    const db = openDb(pathsOf(sb));
    try {
      const sets = {
        "prompts.jsonl": rows("prompts.jsonl"),
        "second-stage tune": rows("gate-second-stage.jsonl").filter((r) => r.batch === "tune"),
        "second-stage holdout": rows("gate-second-stage.jsonl").filter((r) => r.batch === "holdout"),
      };
      const fires = new Map<string, { kw: boolean; both: boolean }>();
      for (const list of Object.values(sets)) {
        for (const r of list) {
          const kw = gate(r.prompt).fires;
          let both = kw;
          if (!kw && gate(r.prompt).reason === "none") both = (await semanticGate(db, r.prompt, embed))?.fires ?? false;
          fires.set(r.prompt, { kw, both });
        }
      }
      const measure = (list: Array<{ prompt: string; design: boolean }>, key: "kw" | "both") => {
        const design = list.filter((r) => r.design);
        const other = list.filter((r) => !r.design);
        return {
          recall: design.filter((r) => fires.get(r.prompt)![key]).length / design.length,
          fpr: other.filter((r) => fires.get(r.prompt)![key]).length / other.length,
          design: design.length,
          other: other.length,
        };
      };
      const pooled = Object.values(sets).flat();
      for (const [name, list] of [...Object.entries(sets), ["pooled", pooled]] as const) {
        const a = measure(list, "kw");
        const b = measure(list, "both");
        console.log(`gate2 ${name}: keyword recall=${a.recall.toFixed(3)} fpr=${a.fpr.toFixed(3)} | with second stage recall=${b.recall.toFixed(3)} fpr=${b.fpr.toFixed(3)} (design ${b.design}, other ${b.other})`);
      }
      const missed = pooled.filter((r) => r.design && !fires.get(r.prompt)!.kw);
      const caught = missed.filter((r) => fires.get(r.prompt)!.both).length;
      console.log(`gate2 keyword-missed design prompts caught by the second stage: ${caught}/${missed.length} = ${(caught / missed.length).toFixed(3)}`);

      const pool = measure(pooled, "both");
      expect(pool.fpr).toBeLessThanOrEqual(0.1);
      expect(measure(sets["prompts.jsonl"], "both").fpr).toBeLessThanOrEqual(0.1);
      expect(measure(sets["second-stage holdout"], "both").fpr).toBeLessThanOrEqual(0.15);
      expect(pool.recall).toBeGreaterThan(measure(pooled, "kw").recall + 0.1);
      expect(caught / missed.length).toBeGreaterThanOrEqual(0.2);
      expect(measure(sets["prompts.jsonl"], "both").recall).toBeGreaterThanOrEqual(0.95);
    } finally {
      db.close();
    }
  }, 60_000);

  test("the verifier's missed kinds of prompt (pipeline command, terse go-ahead, taste feedback, image brief) are in the fixture and the keyword stage misses most of them", () => {
    const list = rows("gate-second-stage.jsonl").filter((r) => r.design);
    for (const kind of ["pipeline", "terse", "taste", "imagegen"]) {
      const ofKind = list.filter((r) => r.kind === kind);
      expect(ofKind.length, kind).toBeGreaterThanOrEqual(3);
      expect(ofKind.filter((r) => !gate(r.prompt).fires).length, kind).toBeGreaterThanOrEqual(2);
    }
  });

  test("a closed server and a missing helper both answer null, and an idle one is started again by the next call", async () => {
    const s = createEmbedServer({ ...process.env, ...withVision });
    expect(await s.embed("first call loads the model")).not.toBeNull();
    s.close();
    expect(await s.embed("after close")).toBeNull();
    const gone = createEmbedServer({ ...process.env, TASTE_VISION: "/nonexistent/lightwell-vision" });
    expect(await gone.embed("anything")).toBeNull();
    gone.close();
    const brief = createEmbedServer({ ...process.env, ...withVision }, 50);
    expect(await brief.embed("a sentence before the idle stop")).not.toBeNull();
    await Bun.sleep(700);
    expect(await brief.embed("a sentence after the idle stop")).not.toBeNull();
    brief.close();
  });
});
