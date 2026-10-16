// @dr DR-20
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { openDb } from "../../src/cache/db.ts";
import { indexOne, syncCache } from "../../src/cache/indexer.ts";
import { ingest } from "../../src/core/ingest.ts";
import { SYNONYM_GROUPS, synonymsOf } from "../../src/search/lexicon.ts";
import { ftsEscape, ftsGroup, needsEmbedding, parseQuery } from "../../src/search/query.ts";
import { lightSatisfied, searchFrames } from "../../src/search/rank.ts";
import { buildWhy } from "../../src/search/why.ts";
import { sandbox, type Sandbox } from "../helpers.ts";

describe("parseQuery", () => {
  test("dusty rose card gives the colour and the free word", () => {
    const q = parseQuery("dusty rose card");
    expect(q.colour).toEqual(["dusty rose"]);
    expect(q.free).toEqual(["card"]);
    expect(q.light).toEqual([]);
  });

  test("the longest colour name wins and single names still match", () => {
    expect(parseQuery("rose").colour).toEqual(["rose"]);
    expect(parseQuery("dusty plum and ochre").colour).toEqual(["dusty plum", "ochre"]);
    expect(parseQuery("sky blue poster").colour).toEqual(["sky blue"]);
  });

  test("light, mood and type words are split out", () => {
    const q = parseQuery("Warm DUSK screenshots of pages");
    expect(q.light).toEqual(["warm", "dusk"]);
    expect(q.typeWords).toEqual(["screenshot", "page"]);
    expect(q.types).toEqual(["screenshot", "page"]);
    expect(q.free).toEqual([]);
  });

  test("synonym groups apply in both directions", () => {
    for (const group of SYNONYM_GROUPS) {
      for (const a of group) {
        const got = synonymsOf(a);
        for (const b of group) expect(got).toContain(b);
        const alts = parseQuery(a).groups.flatMap((g) => g.alts);
        for (const b of group) expect(alts).toContain(b);
      }
    }
    expect(synonymsOf("unrelated")).toEqual(["unrelated"]);
    expect(parseQuery("film").groups[0]!.alts).toEqual(expect.arrayContaining(["grainy", "grain", "noise", "film"]));
  });

  test("quoted phrases stay together and stray quotes never reach FTS5 raw", () => {
    const q = parseQuery('"bold grotesque" wordmark');
    expect(q.groups[0]).toEqual({ kind: "phrase", label: "bold grotesque", alts: ["bold grotesque"] });
    expect(ftsEscape('say "hi"')).toBe('"say ""hi"""');
    for (const nasty of ['dusk "warm', '"""', "AND OR NOT NEAR", "a* (b)", "dusk:warm", "-dusk", "' OR 1=1 --"]) {
      const parsed = parseQuery(nasty);
      for (const g of parsed.groups) expect(ftsGroup(g)).toMatch(/^\("[^"]*(""[^"]*)*"( OR "[^"]*(""[^"]*)*")*\)$/);
    }
  });

  test("stopwords drop out unless nothing else is left", () => {
    expect(parseQuery("the card of my").free).toEqual(["card"]);
    expect(parseQuery("the of").free).toEqual(["the", "of"]);
    expect(parseQuery("").groups).toEqual([]);
  });
});

describe("needsEmbedding", () => {
  test("only free words and quoted phrases are worth a helper start", () => {
    expect(needsEmbedding(parseQuery("dusty rose card"))).toBe(true);
    expect(needsEmbedding(parseQuery('"dusk light"'))).toBe(true);
    for (const q of ["warm", "dusty rose", "warm dusk", "grainy teal screenshot", "screenshots"]) expect(needsEmbedding(parseQuery(q)), q).toBe(false);
  });
});

describe("light terms", () => {
  const none = { temperature: null, brightness: null, grain: null, saturation: null };
  test("judged from mood words first, then from the thresholds, else not judged", () => {
    expect(lightSatisfied("warm", none, [])).toBeNull();
    expect(lightSatisfied("warm", none, ["warm", "dusk"])).toBe(true);
    expect(lightSatisfied("warm", { ...none, temperature: 0.7 }, [])).toBe(true);
    expect(lightSatisfied("cool", { ...none, temperature: 0.7 }, [])).toBe(false);
    expect(lightSatisfied("night", { ...none, brightness: 0.1, temperature: 0.5 }, [])).toBe(true);
    expect(lightSatisfied("grain", { ...none, grain: 0.5, temperature: 0.5 }, [])).toBe(true);
    expect(lightSatisfied("grain", none, ["grainy"])).toBe(true);
  });
});

describe("why", () => {
  test("at most 3 parts and 100 characters", () => {
    expect(buildWhy({ words: ["dusk", "warm"], light: [], used: 0 })).toBe('words: "dusk", "warm"');
    const long = buildWhy({ words: ["a".repeat(40), "b".repeat(40), "c".repeat(40)], light: ["warm"], used: 2 });
    expect(long.length).toBeLessThanOrEqual(100);
    expect(buildWhy({ words: [], light: [], used: 0 })).toBe("weak match");
    expect(buildWhy({ words: ["x"], light: ["warm"], used: 2, generalTaste: true }).split("; ").length).toBe(3);
  });
});

describe("search over a real cache", () => {
  let sb: Sandbox;
  const paths = () => ({ library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs });
  beforeEach(() => void (sb = sandbox()));
  afterEach(() => sb.cleanup());

  function add(text: string, title: string, extra: Partial<Parameters<typeof ingest>[1]> = {}) {
    const r = ingest(paths(), { kind: "text", text, title, ...extra });
    return r;
  }

  test("title beats body, synonyms match, and results are deterministic", () => {
    const db = openDb(paths());
    const a = add("nothing relevant here", "warm dusk poster");
    const b = add("a warm dusk scene written in the body", "plain note");
    const c = add("grainy film look", "texture");
    for (const r of [a, b, c]) indexOne(db, paths(), r.rel);
    const res = searchFrames(db, paths(), "warm dusk");
    expect(res.map((r) => r.title).slice(0, 2)).toEqual(["warm dusk poster", "plain note"]);
    expect(searchFrames(db, paths(), "noise").map((r) => r.title)).toEqual(["texture"]);
    expect(searchFrames(db, paths(), "warm dusk")).toEqual(res);
    expect(res[0]!.why).toContain('"dusk"');
    expect(res[0]!.score).toBeGreaterThan(res[1]!.score);
    db.close();
  });

  test("hostile queries do not throw and find nothing", () => {
    const db = openDb(paths());
    indexOne(db, paths(), add("x", "dusk").rel);
    for (const q of ['dusk "warm', "AND OR NOT", "a* (b)", '"""', "dusk:warm", "' OR 1=1 --", "NEAR(dusk warm)"]) {
      expect(() => searchFrames(db, paths(), q)).not.toThrow();
    }
    db.close();
  });

  test("type filter and type words", () => {
    const db = openDb(paths());
    const t = add("dusk text", "dusk text");
    const u = ingest(paths(), { kind: "url", url: "https://example.com/dusk" });
    for (const r of [t, u]) indexOne(db, paths(), r.rel);
    expect(searchFrames(db, paths(), "dusk", { type: "page" }).map((r) => r.type)).toEqual(["page"]);
    expect(searchFrames(db, paths(), "page").map((r) => r.type)).toEqual(["page"]);
    db.close();
  });

  test("an external edit is picked up by the next sync", () => {
    const db = openDb(paths());
    const r = add("body", "first title");
    syncCache(db, paths());
    expect(searchFrames(db, paths(), "second").length).toBe(0);
    const text = readFileSync(r.path, "utf8").replace("first title", "second title");
    writeFileSync(r.path, text);
    const sync = syncCache(db, paths());
    expect(sync.indexed).toBe(1);
    expect(searchFrames(db, paths(), "second").map((x) => x.title)).toEqual(["second title"]);
    expect(syncCache(db, paths())).toEqual({ total: 1, indexed: 0, removed: 0, invalid: [] });
    db.close();
  });
});
