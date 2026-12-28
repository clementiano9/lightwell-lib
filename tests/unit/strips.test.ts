// @dr DR-18, DR-19, DR-34
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openDb } from "../../src/cache/db.ts";
import { syncCache } from "../../src/cache/indexer.ts";
import { applyStripOps, pinStrip, readStrip } from "../../src/core/edit.ts";
import { parseFrameText, updateFrameFile } from "../../src/core/frame.ts";
import {
  PATCH_END,
  PATCH_START,
  clusterPalette,
  computePatch,
  parsePatchBlock,
  patchFile,
  readLibraryPatch,
  renderPatchBlock,
  typePhrases,
  writeLibraryPatch,
} from "../../src/core/patch.ts";
import { MAX_AUTO_STRIPS, createStrip, cutStrips, findCandidates, fixerFor, setMembers, splitStripBody, titleOf, updateStrip, writeStripPatches } from "../../src/core/strips.ts";
import { pathsOf } from "../daemon-helpers.ts";
import { sandbox, type Sandbox } from "../helpers.ts";
import { seedFrame, type Seeded } from "../seed-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const NOW = new Date(2026, 9, 1, 12, 0, 0);
const fmOf = (f: Seeded) => parseFrameText(readFileSync(f.file, "utf8")).fm;

// Frames whose only shared terms are the given tags; the moods are made-up words that no two frames share.
function cluster(paths: ReturnType<typeof pathsOf>, name: string, shared: string[], size = 5, extra: Record<string, unknown> = {}): Seeded[] {
  return Array.from({ length: size }, (_, i) =>
    seedFrame(paths, { title: `${name} ${i}`, fm: { tags: [...shared, `${name}-solo-${i}`], mood: [`${name}-m${i}a`, `${name}-m${i}b`], palette: ["#2a1f2e"], ...extra } }),
  );
}

function open(paths: ReturnType<typeof pathsOf>) {
  const db = openDb(paths);
  syncCache(db, paths);
  return db;
}

describe("auto strips", () => {
  test("three planted five-frame clusters give three strips with two-term titles", () => {
    const paths = pathsOf(sb);
    const a = cluster(paths, "ca", ["dusk", "grain"]);
    const b = cluster(paths, "cb", ["rose", "card"]);
    const c = cluster(paths, "cc", ["wordmark", "serif"]);
    const noise = Array.from({ length: 5 }, (_, i) => seedFrame(paths, { title: `noise ${i}`, fm: { tags: [`n${i}x`, `n${i}y`], mood: [`nm${i}a`, `nm${i}b`] } }));
    const warm = Array.from({ length: 3 }, (_, i) => seedFrame(paths, { title: `warm ${i}`, fm: { tags: ["warm", "soft"], mood: [`wm${i}a`, `wm${i}b`] } }));
    const db = open(paths);
    try {
      const report = cutStrips(db, paths, NOW);
      expect(report.created.sort()).toEqual(["card-and-rose", "dusk-and-grain", "serif-and-wordmark"]);
      expect(report.retired).toEqual([]);
      for (const [slug, title, members, terms] of [
        ["dusk-and-grain", "dusk and grain", a, ["dusk", "grain"]],
        ["card-and-rose", "card and rose", b, ["card", "rose"]],
        ["serif-and-wordmark", "serif and wordmark", c, ["serif", "wordmark"]],
      ] as const) {
        const strip = readStrip(paths, slug)!;
        expect(strip.fm).toMatchObject({ lightwell: 1, slug, title, pinned: false, by: "auto" });
        expect(strip.fm.rule).toEqual({ tags_any: terms, mood_any: [] });
        expect(strip.fm.fixer).toBe(terms.join(", "));
        for (const f of members) expect(fmOf(f).strips).toEqual([slug]);
      }
      for (const f of [...noise, ...warm]) expect(fmOf(f).strips).toBeUndefined();
      syncCache(db, paths);
      expect((db.query("SELECT slug FROM strips ORDER BY slug").all() as Array<{ slug: string }>).map((r) => r.slug)).toEqual(["card-and-rose", "dusk-and-grain", "serif-and-wordmark"]);
    } finally {
      db.close();
    }
  });

  test("cutting again changes nothing", () => {
    const paths = pathsOf(sb);
    cluster(paths, "ca", ["dusk", "grain"]);
    cluster(paths, "cb", ["rose", "card"]);
    const db = open(paths);
    try {
      cutStrips(db, paths, NOW);
      syncCache(db, paths);
      const files = ["strips/dusk-and-grain.md", "strips/card-and-rose.md"].map((p) => join(paths.library, p));
      const before = files.map((f) => [readFileSync(f, "utf8"), statSync(f).mtimeMs]);
      const frameMtimes = new Map<string, number>();
      for (const r of db.query("SELECT path FROM frames").all() as Array<{ path: string }>) frameMtimes.set(r.path, statSync(join(paths.library, r.path)).mtimeMs);
      const second = cutStrips(db, paths, new Date(NOW.getTime() + 86_400_000));
      expect(second).toEqual({ created: [], updated: [], retired: [] });
      expect(files.map((f) => [readFileSync(f, "utf8"), statSync(f).mtimeMs])).toEqual(before);
      for (const [rel, m] of frameMtimes) expect(statSync(join(paths.library, rel)).mtimeMs).toBe(m);
    } finally {
      db.close();
    }
  });

  test("at most eight unpinned strips, and overlapping candidates collapse to one", () => {
    const paths = pathsOf(sb);
    for (let i = 0; i < 11; i++) cluster(paths, `g${i}`, [`aa${i}`, `bb${i}`], 4 + (i % 3));
    const db = open(paths);
    try {
      expect(cutStrips(db, paths, NOW).created).toHaveLength(MAX_AUTO_STRIPS);
    } finally {
      db.close();
    }
    const frames = [0, 1, 2, 3, 4, 5].map((i) => ({ uid: `u${i}`, terms: i < 5 ? ["x", "y", "z"] : ["x", "y", `solo${i}`] }));
    const found = findCandidates(frames);
    expect(found).toHaveLength(1);
    expect(titleOf(found[0]!)).toBe("x and y");
    expect(found[0]!.members).toHaveLength(6);
    expect(findCandidates([{ uid: "a", terms: ["p", "q"] }, { uid: "b", terms: ["p", "q"] }, { uid: "c", terms: ["p", "q"] }])).toEqual([]);
  });

  test("a term on most of the library does not define a strip", () => {
    const frames = Array.from({ length: 30 }, (_, i) => ({ uid: `u${i}`, terms: ["everything", i < 6 ? "special" : `own${i}`, i < 6 ? "other" : `own2-${i}`] }));
    const found = findCandidates(frames);
    expect(found.map(titleOf)).toEqual(["other and special"]);
  });

  test("a cut after 20 more frames keeps every group that still qualifies, with its place and name", () => {
    const paths = pathsOf(sb);
    cluster(paths, "ca", ["dusk", "grain"], 4);
    cluster(paths, "cb", ["rose", "card"], 4);
    const db = open(paths);
    try {
      cutStrips(db, paths, NOW);
      updateStrip(paths, "dusk-and-grain", { title: "Evenings" });
      const before = readStrip(paths, "dusk-and-grain")!.fm;
      // Stronger pairs than the old ones, enough of them to take every place in a fresh cut.
      for (let i = 0; i < 10; i++) cluster(paths, `n${i}`, [`aa${i}`, `bb${i}`], 6);
      syncCache(db, paths);
      const report = cutStrips(db, paths, NOW);
      expect(report.retired).toEqual([]);
      expect(report.created).toHaveLength(MAX_AUTO_STRIPS - 2);
      const after = readStrip(paths, "dusk-and-grain")!.fm;
      expect([after.title, after.order]).toEqual(["Evenings", before.order]);
    } finally {
      db.close();
    }
  });

  test("a group is retired under four fitting frames, unless it is switched off for the cloud", () => {
    const paths = pathsOf(sb);
    const a = cluster(paths, "ca", ["dusk", "grain"], 4);
    const b = cluster(paths, "cb", ["rose", "card"], 4);
    const db = open(paths);
    try {
      cutStrips(db, paths, NOW);
      updateStrip(paths, "card-and-rose", { cloud: "off" });
      // The library stops using one term of each pair.
      for (const f of [a[0]!, b[0]!]) updateFrameFile(f.file, (doc) => void (doc.fm.tags = ["other"]));
      syncCache(db, paths);
      expect(cutStrips(db, paths, NOW).retired).toEqual(["dusk-and-grain"]);
      expect(fmOf(a[1]!).strips).toBeUndefined();
      expect(readStrip(paths, "card-and-rose")!.fm.cloud).toBe("off");
      expect(fmOf(b[0]!).strips).toEqual(["card-and-rose"]);
    } finally {
      db.close();
    }
  });

  test("the palette counts frames, keeps two neutrals at most, and type comes from typography tags", () => {
    const frames = [
      { palette: ["#ffffff", "#111111", "#808080", "#d12f2f"], weight: 1 },
      { palette: ["#ffffff", "#111111", "#808080", "#d12f2f"], weight: 1 },
      { palette: ["#f5f5f5", "#00aa00"], weight: 1 },
      { palette: ["#ffffff"], weight: 1 },
    ];
    expect(clusterPalette(frames)).toEqual(["#ffffff", "#111111", "#d12f2f"]);
    // A colour in many frames comes before a louder one in few; strength only breaks a tie.
    const quiet = Array.from({ length: 5 }, () => ({ palette: ["#5b7285"], weight: 1 }));
    const loud = Array.from({ length: 2 }, () => ({ palette: ["#ff3300", "#b06a8c"], weight: 1 }));
    expect(clusterPalette([...quiet, ...loud], 2)).toEqual(["#5b7285", "#ff3300"]);

    const paths = pathsOf(sb);
    seedFrame(paths, { title: "Tagged", fm: { tags: ["condensed", "light"] } });
    const db = open(paths);
    try {
      expect(computePatch(db, { now: NOW }).type).toBe("condensed");
    } finally {
      db.close();
    }
  });

  test("fixer is the three most shared terms", () => {
    expect(fixerFor([["a", "b", "c", "x"], ["a", "b", "c", "y"], ["a", "b", "d"], ["a", "c", "d"]])).toBe("a, b, c");
  });

  test("the fixer says what the title does not: no title terms, nothing only one member has, owner words first, mood words last", () => {
    const members = [
      ["bright", "muted", "calm", "wordmark", "large type", "ink"],
      ["bright", "muted", "calm", "wordmark", "large type"],
      ["bright", "muted", "calm", "quiet", "large type"],
      ["bright", "muted", "calm", "quiet", "solo-a"],
    ];
    const title = new Set(["bright", "muted"]);
    const light = new Set(["bright", "muted", "calm"]);
    expect(fixerFor(members, { exclude: title })).toBe("calm, large type, quiet");
    expect(fixerFor(members, { exclude: title, light })).toBe("large type, quiet, wordmark");
    expect(fixerFor(members, { exclude: title, light, owner: new Set(["ink", "quiet"]) })).toBe("quiet, large type, wordmark");
    expect(fixerFor(members, { exclude: new Set(["bright", "muted", "calm", "large type", "quiet", "wordmark"]) })).toBe("");
    expect(fixerFor([["only", "one"]], { exclude: new Set(["only"]) })).toBe("one");
  });

  test("a group is cut from two mood words or two other tags, never one of each", () => {
    const frames = Array.from({ length: 5 }, (_, i) => ({ uid: `u${i}`, terms: ["wordmark", "warm", "quiet"], light: ["warm", "quiet"] }));
    expect(findCandidates(frames).map(titleOf)).toEqual(["quiet and warm"]);
    const tagged = Array.from({ length: 5 }, (_, i) => ({ uid: `t${i}`, terms: ["wordmark", "large type", "warm"], light: ["warm"] }));
    expect(findCandidates(tagged).map(titleOf)).toEqual(["large type and wordmark"]);
  });

  test("a cut group names its fixer from owner words and non-light tags, not from the title's mood pair", () => {
    const paths = pathsOf(sb);
    const frames = Array.from({ length: 5 }, (_, i) =>
      seedFrame(paths, { title: `bm ${i}`, fm: { mood: i < 4 ? ["bright", "muted", "calm"] : ["bright", "muted"], tags: ["wordmark", `bm-solo-${i}`], tags_owner: i < 3 ? ["wordmark"] : [], palette: ["#2a1f2e"] } }),
    );
    const db = open(paths);
    try {
      cutStrips(db, paths, NOW);
      const strip = readStrip(paths, "bright-and-muted")!;
      expect(strip.fm.rule).toEqual({ tags_any: [], mood_any: ["bright", "muted"] });
      expect(strip.fm.fixer).toBe("wordmark, calm");
      for (const f of frames) expect(fmOf(f).strips).toEqual(["bright-and-muted"]);
    } finally {
      db.close();
    }
  });

  test("a pinned strip keeps a member that loses its tag; an unpinned one drops it", () => {
    const paths = pathsOf(sb);
    const a = cluster(paths, "ca", ["dusk", "grain"], 5);
    const b = cluster(paths, "cb", ["rose", "card"], 5);
    const db = open(paths);
    try {
      cutStrips(db, paths, NOW);
      pinStrip(paths, "dusk-and-grain");
      for (const [frame, tag] of [[a[0]!, "grain"], [b[0]!, "rose"]] as const) updateFrameFile(frame.file, (doc) => void (doc.fm.tags = doc.fm.tags.filter((t: string) => t !== tag)));
      syncCache(db, paths);
      const second = cutStrips(db, paths, NOW);
      expect(fmOf(a[0]!).strips).toEqual(["dusk-and-grain"]);
      expect(fmOf(b[0]!).strips).toBeUndefined();
      expect(fmOf(b[1]!).strips).toEqual(["card-and-rose"]);
      expect(second.retired).toEqual([]);
      expect(readStrip(paths, "dusk-and-grain")!.fm.pinned).toBe(true);
    } finally {
      db.close();
    }
  });

  test("a strip that falls under four members is retired and leaves the frames clean", () => {
    const paths = pathsOf(sb);
    const a = cluster(paths, "ca", ["dusk", "grain"], 4);
    const db = open(paths);
    try {
      expect(cutStrips(db, paths, NOW).created).toEqual(["dusk-and-grain"]);
      updateFrameFile(a[0]!.file, (doc) => void (doc.fm.tags = ["dusk"]));
      syncCache(db, paths);
      const r = cutStrips(db, paths, NOW);
      expect(r.retired).toEqual(["dusk-and-grain"]);
      expect(existsSync(join(paths.library, "strips", "dusk-and-grain.md"))).toBe(false);
      for (const f of a) expect(fmOf(f).strips).toBeUndefined();
    } finally {
      db.close();
    }
  });

  test("owner strips and owner removals are respected", () => {
    const paths = pathsOf(sb);
    const a = cluster(paths, "ca", ["dusk", "grain"], 5);
    createStrip(paths, { title: "Card and rose", intro: "Mine." }, NOW);
    const b = cluster(paths, "cb", ["rose", "card"], 5);
    const db = open(paths);
    try {
      const r = cutStrips(db, paths, NOW);
      expect(r.created).toEqual(["dusk-and-grain"]);
      expect(fmOf(a[0]!).strips).toEqual(["dusk-and-grain"]);
      updateFrameFile(a[0]!.file, (doc) => applyStripOps(doc.fm, [{ op: "remove", slug: "dusk-and-grain" }]));
      syncCache(db, paths);
      expect(cutStrips(db, paths, NOW)).toEqual({ created: [], updated: [], retired: [] });
      expect(readStrip(paths, "card-and-rose")!.fm.by).toBe("owner");
      expect(readStrip(paths, "card-and-rose")!.body).toContain("Mine.");
      for (const f of b) expect(fmOf(f).strips).toBeUndefined();
      expect(fmOf(a[0]!).strips).toBeUndefined();
      expect(fmOf(a[0]!).strips_removed).toEqual(["dusk-and-grain"]);
      expect(fmOf(a[1]!).strips).toEqual(["dusk-and-grain"]);
    } finally {
      db.close();
    }
  });

  test("frames tagged avoid or marked not this twice are left out of automatic groups and lose a group they were in", () => {
    const paths = pathsOf(sb);
    const a = cluster(paths, "ca", ["dusk", "grain"], 5);
    const b = cluster(paths, "cb", ["rose", "card"], 4);
    const db = open(paths);
    try {
      expect(cutStrips(db, paths, NOW).created.sort()).toEqual(["card-and-rose", "dusk-and-grain"]);
      updateFrameFile(a[0]!.file, (doc) => void (doc.fm.tags_owner = ["avoid"]));
      updateFrameFile(b[0]!.file, (doc) => void (doc.fm.feedback = { used: 0, not_this: 2, last: null }));
      syncCache(db, paths);
      const r = cutStrips(db, paths, NOW);
      expect(r.retired).toEqual(["card-and-rose"]);
      expect(fmOf(a[0]!).strips).toBeUndefined();
      for (const f of a.slice(1)) expect(fmOf(f).strips).toEqual(["dusk-and-grain"]);
      for (const f of b) expect(fmOf(f).strips).toBeUndefined();
    } finally {
      db.close();
    }
  });

  test("an avoided frame's terms do not decide a group's fixer or whether a pair is common enough", () => {
    const paths = pathsOf(sb);
    const base = cluster(paths, "ca", ["dusk", "grain"], 4);
    const loud = seedFrame(paths, { title: "loud", fm: { tags: ["dusk", "grain", "neon"], mood: ["ca-m9a"], tags_owner: ["avoid"] } });
    const db = open(paths);
    try {
      const r = cutStrips(db, paths, NOW);
      expect(r.created).toEqual(["dusk-and-grain"]);
      expect(fmOf(loud).strips).toBeUndefined();
      expect(String(readStrip(paths, "dusk-and-grain")!.fm.fixer)).not.toContain("neon");
      for (const f of base) expect(fmOf(f).strips).toEqual(["dusk-and-grain"]);
    } finally {
      db.close();
    }
  });

  test("mood words count as terms too", () => {
    const frames = Array.from({ length: 4 }, (_, i) => ({ uid: `u${i}`, terms: ["grainy", "dusk", `t${i}`] }));
    expect(findCandidates(frames).map(titleOf)).toEqual(["dusk and grainy"]);
  });
});

describe("owner-made groups", () => {
  test("create, edit and set members", () => {
    const paths = pathsOf(sb);
    const frames = Array.from({ length: 3 }, (_, i) => seedFrame(paths, { title: `member ${i}` }));
    const db = open(paths);
    try {
      const made = createStrip(paths, { title: "Quiet cards", intro: "Soft light.", fixer: "muted, soft", pinned: true }, NOW);
      expect(made).toMatchObject({ slug: "quiet-cards", pinned: true, by: "owner", intro: "Soft light.", fixer: "muted, soft" });
      expect(() => createStrip(paths, { title: "Quiet cards" })).toThrow(/already exists/);
      expect(() => updateStrip(paths, "quiet-cards", { fixer: "one two three four five six seven eight nine ten eleven" })).toThrow(/10 words/);
      expect(() => updateStrip(paths, "nope", { title: "x" })).toThrow(/no group/);
      expect(updateStrip(paths, "quiet-cards", { fixer: null }).fixer).toBeNull();

      expect(setMembers(db, paths, "quiet-cards", [frames[0]!.uid, frames[1]!.uid])).toEqual({ added: 2, removed: 0 });
      syncCache(db, paths);
      expect(setMembers(db, paths, "quiet-cards", [frames[1]!.uid, frames[2]!.uid])).toEqual({ added: 1, removed: 1 });
      expect(fmOf(frames[0]!).strips).toBeUndefined();
      expect(fmOf(frames[0]!).strips_removed).toEqual(["quiet-cards"]);
      expect(fmOf(frames[2]!).strips).toEqual(["quiet-cards"]);
      expect(() => setMembers(db, paths, "quiet-cards", ["01ZZZZZZZZZZZZZZZZZZZZZZZZ"])).toThrow(/no frame/);
    } finally {
      db.close();
    }
  });

  test("a group's introduction survives edits that leave it alone, and splits from its patch block", () => {
    const paths = pathsOf(sb);
    createStrip(paths, { title: "Intro group", intro: "First paragraph.\n\nSecond paragraph." }, NOW);
    const db = open(paths);
    try {
      pinStrip(paths, "intro-group");
      seedFrame(paths, { title: "m", fm: { strips: ["intro-group"], palette: ["#ffffff"], mood: ["clean", "soft"] } });
      syncCache(db, paths);
      expect(writeStripPatches(db, paths, NOW)).toBe(1);
      const body = readStrip(paths, "intro-group")!.body;
      expect(body.startsWith("First paragraph.\n\nSecond paragraph.\n\n## Patch\n" + PATCH_START)).toBe(true);
      expect(body).toContain("palette: #ffffff");
      expect(body).toContain("from: group intro-group; updated 2026-10-01");
      expect(splitStripBody(body).intro).toBe("First paragraph.\n\nSecond paragraph.");
      expect(splitStripBody(body).patch).toContain("mood: clean, soft");
      expect(writeStripPatches(db, paths, NOW)).toBe(0);
      expect(updateStrip(paths, "intro-group", { intro: "Rewritten." }).intro).toBe("Rewritten.");
      expect(readStrip(paths, "intro-group")!.body).toContain(PATCH_START);
    } finally {
      db.close();
    }
  });

  test("unpinned groups get no patch block", () => {
    const paths = pathsOf(sb);
    createStrip(paths, { title: "Loose group" }, NOW);
    const db = open(paths);
    try {
      expect(writeStripPatches(db, paths, NOW)).toBe(0);
      expect(readStrip(paths, "loose-group")!.body).toBe("");
    } finally {
      db.close();
    }
  });
});

describe("PATCH.md", () => {
  test("avoid lists frames tagged avoid and frames marked not this twice", () => {
    const paths = pathsOf(sb);
    seedFrame(paths, { title: "Anchor Home", fm: { tags_owner: ["avoid"], tags: ["avoid"], mood: ["vivid", "loud"], palette: ["#6a1bff"] } });
    seedFrame(paths, { title: "Disliked twice", fm: { feedback: { used: 0, not_this: 2, last: null } } });
    seedFrame(paths, { title: "Disliked once", fm: { feedback: { used: 0, not_this: 1, last: null } } });
    seedFrame(paths, { title: "Fine", fm: { tags: ["card"] } });
    const db = open(paths);
    try {
      const p = computePatch(db, { now: NOW });
      expect(p.avoid).toBe("Anchor Home; Disliked twice");
      expect(p.from).toBe("pinned strips and frames marked used; updated 2026-10-01");
    } finally {
      db.close();
    }
  });

  test("mood, palette and type come from the frames and the owner's words", () => {
    const paths = pathsOf(sb);
    seedFrame(paths, { title: "One", fm: { mood: ["dusk", "grainy", "warm"], palette: ["#2a1f2e", "#d9a066"], note: "Quiet white ground, one bold grotesque wordmark. Grain, dusk light.", tags_owner: ["wordmark"], tags: ["wordmark"] } });
    seedFrame(paths, { title: "Two", fm: { mood: ["dusk", "warm"], palette: ["#2b2030", "#d9a066", "#f2d9b8"], note: "White heavy sans, big photo.", tags_owner: ["serif"], tags: ["serif"] } });
    seedFrame(paths, { title: "Three", fm: { mood: ["muted", "soft"], palette: ["#e7e2da"], feedback: { used: 2, not_this: 0, last: null } } });
    const db = open(paths);
    try {
      const p = computePatch(db, { now: NOW });
      expect(p.mood).toEqual(["dusk", "muted", "soft", "warm"]);
      expect(p.palette).toHaveLength(4);
      expect(p.palette.slice(0, 2).sort()).toEqual(["#2a1f2e", "#e7e2da"]);
      expect(p.palette).toContain("#d9a066");
      expect(p.palette.filter((h) => ["#2a1f2e", "#2b2030"].includes(h))).toHaveLength(1);
      expect(p.type).toBe("one bold grotesque wordmark; serif; white heavy sans");
      expect(p.type).not.toContain("dusk light");
    } finally {
      db.close();
    }
  });

  test("avoid and not-this frames add nothing to the palette, mood or type, only to the avoid line", () => {
    const paths = pathsOf(sb);
    for (const n of ["Anchor Content", "Anchor Home", "Anchor Select"]) {
      seedFrame(paths, { title: n, fm: { tags_owner: ["avoid"], mood: ["vivid", "loud"], palette: ["#6a1bff", "#50adcd"], note: "the thing to avoid, heavy serif everywhere" } });
    }
    seedFrame(paths, { title: "Disliked twice", fm: { mood: ["cool", "bright"], palette: ["#7c79ca"], feedback: { used: 0, not_this: 2, last: null } } });
    seedFrame(paths, { title: "The Little Fox", fm: { mood: ["grainy", "warm"], palette: ["#2a1f2e", "#d9a066"], note: "Grain, dusk light, soft polygon shapes, warm gradient." } });
    const db = open(paths);
    try {
      const p = computePatch(db, { now: NOW });
      expect(p.palette).toEqual(["#2a1f2e", "#d9a066"]);
      expect(p.mood).toEqual(["grainy", "warm"]);
      expect(p.type).toBe("");
      expect(p.avoid).toBe("Anchor Content; Anchor Home; Anchor Select; Disliked twice");
      expect(computePatch(db, { strip: "none-such", now: NOW }).palette).toEqual([]);
    } finally {
      db.close();
    }
  });

  test("with nothing pinned or used a frame with an owner note weighs double; once something is used the rule steps aside", () => {
    const paths = pathsOf(sb);
    seedFrame(paths, { title: "Noted", fm: { palette: ["#d9a066"], mood: ["warm", "soft"], note: "kept for the glow" } });
    seedFrame(paths, { title: "Plain", fm: { palette: ["#0000ff"], mood: ["cool", "clean"] } });
    const db = open(paths);
    try {
      // Both count, and the noted one leads although the other colour is stronger.
      expect(computePatch(db, { now: NOW }).palette).toEqual(["#d9a066", "#0000ff"]);
      expect(computePatch(db, { now: NOW }).mood).toEqual(["soft", "warm", "clean", "cool"]);
      seedFrame(paths, { title: "Used", fm: { palette: ["#00aa00"], mood: ["muted", "soft"], feedback: { used: 1, not_this: 0, last: null } } });
      syncCache(db, paths);
      expect(computePatch(db, { now: NOW }).palette[0]).toBe("#00aa00");
    } finally {
      db.close();
    }
  });

  test("pure helpers: similar colours merge, weights double, lighting words are not typefaces", () => {
    expect(clusterPalette([{ palette: ["#d9a066", "#2a1f2e"], weight: 2 }, { palette: ["#d8a068"], weight: 1 }])).toEqual(["#2a1f2e", "#d9a066"]);
    expect(clusterPalette([{ palette: ["#ff0000"], weight: 1 }, { palette: ["#0000ff"], weight: 2 }])).toEqual(["#0000ff", "#ff0000"]);
    expect(clusterPalette([{ palette: ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666", "#ff0000", "#00ff00"], weight: 1 }], 3)).toHaveLength(3);
    expect(typePhrases(["Soft dusk light, warm gradient.", "Condensed light sans; huge numbers"], [])).toEqual(["condensed light sans"]);
    expect(typePhrases(["a serif headline", "a serif headline", "mono labels"], ["Slab", "avoid"])).toEqual(["a serif headline", "mono labels", "slab"]);
    expect(typePhrases([], [])).toEqual([]);
  });

  test("the block round trips through its text form", () => {
    const p = { palette: ["#2a1f2e", "#d9a066"], mood: ["dusk", "grain"], type: "one bold grotesque wordmark; white heavy sans", avoid: "Anchor Home", from: "pinned strips and frames marked used; updated 2026-10-01" };
    expect(parsePatchBlock(renderPatchBlock(p))).toEqual(p);
    expect(parsePatchBlock("no markers")).toBeNull();
    expect(renderPatchBlock({ palette: [], mood: [], type: "", avoid: "", from: "x" })).toBe(`${PATCH_START}\nfrom: x\n${PATCH_END}`);
  });

  test("regenerating keeps the owner's text byte for byte", () => {
    const paths = pathsOf(sb);
    seedFrame(paths, { title: "A", fm: { mood: ["warm", "soft"], palette: ["#d9a066"] } });
    const db = open(paths);
    try {
      expect(writeLibraryPatch(db, paths, NOW)).toBe(true);
      const first = readFileSync(patchFile(paths), "utf8");
      expect(first).toBe(`# Patch\n${renderPatchBlock(computePatch(db, { now: NOW }))}\n## Owner notes\n`);
      expect(writeLibraryPatch(db, paths, NOW)).toBe(false);

      const owner = "\n## Owner notes\n\nKeep it **quiet**.\n  trailing spaces  \n\nDon't use gradients ✨\r\nwindows line\n\n\n";
      const above = "# Patch\nA note above the block that I wrote.\n";
      writeFileSync(patchFile(paths), above + renderPatchBlock(computePatch(db, { now: NOW })) + owner);
      seedFrame(paths, { title: "B", fm: { mood: ["dusk", "grainy"], palette: ["#2a1f2e"] } });
      syncCache(db, paths);
      expect(writeLibraryPatch(db, paths, new Date(2026, 9, 2))).toBe(true);
      const next = readFileSync(patchFile(paths), "utf8");
      expect(next.startsWith(above + PATCH_START)).toBe(true);
      expect(next.endsWith(PATCH_END + owner)).toBe(true);
      expect(next).toContain("updated 2026-10-02");
      expect(readLibraryPatch(paths)!.palette).toEqual(expect.arrayContaining(["#2a1f2e"]));

      writeFileSync(patchFile(paths), "# My own file without markers\n\nstuff\n");
      expect(writeLibraryPatch(db, paths, NOW)).toBe(true);
      const appended = readFileSync(patchFile(paths), "utf8");
      expect(appended.startsWith("# My own file without markers\n\nstuff\n\n" + PATCH_START)).toBe(true);
      expect(writeLibraryPatch(db, paths, NOW)).toBe(false);
    } finally {
      db.close();
    }
  });

  test("pinned groups and used frames weigh double in the palette", () => {
    const paths = pathsOf(sb);
    seedFrame(paths, { title: "Plain one", fm: { palette: ["#ff0000"], mood: ["vivid", "bright"] } });
    seedFrame(paths, { title: "Plain two", fm: { palette: ["#ff0000"], mood: ["vivid", "bright"] } });
    seedFrame(paths, { title: "Used", fm: { palette: ["#0000ff"], mood: ["cool", "clean"], feedback: { used: 1, not_this: 0, last: null } } });
    seedFrame(paths, { title: "Pinned", fm: { palette: ["#00aa00"], mood: ["muted", "soft"], strips: ["fav"] } });
    seedFrame(paths, { title: "Also blue", fm: { palette: ["#0000ff"] } });
    seedFrame(paths, { title: "Also green", fm: { palette: ["#00aa00"] } });
    createStrip(paths, { title: "Fav", pinned: true }, NOW);
    const db = open(paths);
    try {
      const p = computePatch(db, { now: NOW });
      // Green reaches as many frames as red; only the pinned frame counting double puts it ahead.
      expect(p.palette).toEqual(["#0000ff", "#00aa00", "#ff0000"]);
      expect(computePatch(db, { strip: "fav", now: NOW }).palette).toEqual(["#00aa00"]);
      expect(computePatch(db, { strip: "fav", now: NOW }).from).toBe("group fav; updated 2026-10-01");
    } finally {
      db.close();
    }
  });
});
