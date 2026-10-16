// @dr DR-15, DR-17
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { mergeTags, rejectReason, type TagInput, type TagStats } from "../../src/enrich/stages/tags.ts";
import { serializeFrame } from "../../src/core/frame.ts";
import { ulid } from "../../src/core/ids.ts";
import { validateFrame } from "../../src/core/schema.ts";
import { addFixture, getFrame, hasMagick, hasVision, withVision } from "../enrich-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";

const quiet: TagStats = { frames: 10, countWith: () => 0 };
const base = (over: Partial<TagInput> = {}): TagInput => ({
  owner: [],
  removed: [],
  vocabulary: new Set(),
  mood: [],
  labels: [],
  largeType: false,
  wordmark: false,
  ytTags: [],
  title: "",
  ocr: "",
  url: "",
  stats: quiet,
  ...over,
});

describe("mergeTags", () => {
  test("20 candidates give 7 tags, vision labels supply at most 3 of them, and every auto tag says why", () => {
    const labels = Array.from({ length: 20 }, (_, i) => ({ label: `label ${String.fromCharCode(97 + i)}`, conf: 0.95 - i * 0.02 }));
    const words = ["quiet", "paper", "ink", "linen", "stone"];
    const r = mergeTags(base({ labels, mood: ["dusk", "warm", "grainy"], vocabulary: new Set(words), ocr: words.join(" ") }));
    expect(r.tags).toHaveLength(7);
    expect(r.auto).toHaveLength(7);
    for (const t of r.auto) {
      expect(r.why[t], t).toBeTruthy();
      expect(r.why[t]!.length).toBeLessThanOrEqual(60);
    }
    expect(r.auto.filter((t) => t.startsWith("label "))).toEqual(["label a", "label b"]);
    expect(r.auto.slice(0, 5).sort()).toEqual([...words].sort());
  });

  test("vision labels alone give at most three tags: the most confident ones, the most specific of equals", () => {
    const labels = Array.from({ length: 20 }, (_, i) => ({ label: `label ${String.fromCharCode(97 + i)}`, conf: 0.95 - i * 0.02 }));
    const r = mergeTags(base({ labels }));
    expect(r.auto).toEqual(["label a", "label b", "label c"]);
    const branch = mergeTags(base({ labels: ["animal", "arthropods", "insect", "ladybug"].map((label) => ({ label, conf: 0.44 })) }));
    expect(branch.auto.sort()).toEqual(["arthropods", "insect", "ladybug"]);
    const lowTail = mergeTags(base({ labels: [{ label: "sign", conf: 0.04 }, { label: "people", conf: 0.02 }, { label: "document", conf: 0.9 }, { label: "screenshot", conf: 0.9 }] }));
    expect(lowTail.auto.sort()).toEqual(["people", "sign"]);
  });

  test("the cap counts only labels that survive the stoplist, the mood test and the owner's vocabulary", () => {
    const labels = ["screenshot", "document", "warm", "sky", "poster", "tile", "frame"].map((label, i) => ({ label, conf: 0.9 - i * 0.05 }));
    const r = mergeTags(base({ labels, mood: ["warm"], vocabulary: new Set(["sky"]), title: "sky" }));
    expect(r.auto.sort()).toEqual(["frame", "poster", "sky", "tile"]);
    expect(r.why.sky).toContain("your word in title");
    expect(r.rejected).toContainEqual({ tag: "warm", reason: "mood" });
  });

  test("an owner-vocabulary term beats a 0.9 vision label", () => {
    const r = mergeTags(base({ vocabulary: new Set(["dusk"]), title: "A dusk poster", labels: [{ label: "sky", conf: 0.9 }], max: 1 }));
    expect(r.auto).toEqual(["dusk"]);
    expect(r.why.dusk).toContain("your word in title");
    const second = mergeTags(base({ vocabulary: new Set(["dusk"]), ocr: "dusk light", labels: [{ label: "sky", conf: 0.9 }], max: 2 }));
    expect(second.auto).toEqual(["dusk", "sky"]);
    const labelOnly = mergeTags(base({ vocabulary: new Set(["sky"]), labels: [{ label: "sky", conf: 0.5 }], max: 2 }));
    expect(labelOnly.why.sky).toContain("your word in vision label");
  });

  test("scores follow the PRD weights: label x 0.8, large type 0.5, video tag 0.4", () => {
    const r = mergeTags(
      base({ mood: ["warm"], labels: [{ label: "poster", conf: 0.7 }, { label: "tile", conf: 0.6 }], largeType: true, ytTags: ["reel", "three word tag"] }),
    );
    expect(r.auto).toEqual(["poster", "large type", "tile", "reel"]);
    expect(r.auto).not.toContain("three word tag");
  });

  test("a mood word is never an automatic tag as well, however it is found", () => {
    const mood = ["grainy", "warm"];
    const r = mergeTags(base({ mood, vocabulary: new Set(["warm", "dusk"]), ocr: "warm welcome, dusk walk", labels: [{ label: "warm", conf: 0.9 }, { label: "poster", conf: 0.7 }] }));
    expect(r.auto).toEqual(["dusk", "poster"]);
    expect(r.tags.filter((t) => mood.includes(t))).toEqual([]);
    expect(r.rejected).toContainEqual({ tag: "warm", reason: "mood" });
    const noMood = mergeTags(base({ vocabulary: new Set(["warm"]), ocr: "warm welcome" }));
    expect(noMood.auto).toEqual(["warm"]);
    expect(mergeTags(base({ owner: ["warm"], mood })).tags).toEqual(["warm"]);
  });

  test("labels that restate the frame type or are generic taxonomy terms are not tags", () => {
    const labels = ["screenshot", "document", "consumer_electronics", "machine", "video", "poster", "sky"].map((label, i) => ({ label, conf: 0.9 - i * 0.01 }));
    const r = mergeTags(base({ labels }));
    expect(r.auto).toEqual(["poster", "sky"]);
    expect(r.rejected.filter((x) => x.reason === "generic").map((x) => x.tag).sort()).toEqual(["consumer electronics", "document", "machine", "screenshot", "video"]);
    const owned = mergeTags(base({ labels, vocabulary: new Set(["document"]) }));
    expect(owned.auto).toContain("document");
  });

  test("a label the owner already tagged or removed does not use up one of the three", () => {
    const labels = ["sky", "cloud", "poster", "tile", "frame"].map((label, i) => ({ label, conf: 0.9 - i * 0.05 }));
    const r = mergeTags(base({ owner: ["sky"], removed: ["cloud"], labels }));
    expect(r.tags).toEqual(["sky", "poster", "tile", "frame"]);
  });

  test("6 leak strings are rejected, wherever they come from", () => {
    const leaks = ["Sure, here are some tags", "as an AI language model", "tag: dusk", "I cannot help with that", "here are the tags", "this label has far too many words"];
    for (const leak of leaks) expect(rejectReason(leak, quiet), leak).not.toBeNull();
    const r = mergeTags(base({ labels: [...leaks, "tag soup"].map((l) => ({ label: l, conf: 0.99 })), ytTags: leaks }));
    expect(r.auto).toEqual([]);
    expect(r.rejected.length).toBeGreaterThanOrEqual(6);
  });

  test("a term on more than 40% of 50 or more frames is a runaway; on fewer frames it is not", () => {
    const stats = (frames: number, warm: number): TagStats => ({ frames, countWith: (t) => (t === "warm" ? warm : 0) });
    const input = (s: TagStats) => base({ labels: [{ label: "warm", conf: 0.8 }, { label: "dusk", conf: 0.8 }], stats: s });
    expect(mergeTags(input(stats(60, 42))).auto).toEqual(["dusk"]);
    expect(mergeTags(input(stats(60, 42))).rejected).toContainEqual({ tag: "warm", reason: "runaway" });
    expect(mergeTags(input(stats(60, 24))).auto).toEqual(["dusk", "warm"]);
    expect(mergeTags(input(stats(40, 40))).auto).toEqual(["dusk", "warm"]);
  });

  test("owner tags are never dropped and come first; removed tags stay out", () => {
    const labels = Array.from({ length: 12 }, (_, i) => ({ label: `thing ${i}`, conf: 0.9 }));
    const five = mergeTags(base({ owner: ["a", "b", "c", "d", "e"], labels }));
    expect(five.tags.slice(0, 5)).toEqual(["a", "b", "c", "d", "e"]);
    expect(five.tags).toHaveLength(7);
    expect(five.auto).toHaveLength(2);
    const seven = mergeTags(base({ owner: ["a", "b", "c", "d", "e", "f", "g"], labels }));
    expect(seven.tags).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    expect(seven.auto).toEqual([]);
    const owned = mergeTags(base({ owner: ["warm"], mood: ["warm", "dusk"], removed: ["dusk"] }));
    expect(owned.tags).toEqual(["warm"]);
  });

  test("underscored vision labels read as words and the result validates", () => {
    const r = mergeTags(base({ labels: [{ label: "night_sky", conf: 0.8 }] }));
    expect(r.auto).toEqual(["night sky"]);
    expect(r.why["night sky"]).toBe("vision label: night sky 0.80");
  });
});

describe("tags stage on a library", () => {
  let sb: Sandbox;
  beforeEach(() => void (sb = sandbox()));
  afterEach(() => sb.cleanup());

  test.skipIf(!hasMagick || !hasVision)("on a 60-frame library the mood words stay moods and filler tags are not reused", async () => {
    const dir = join(sb.home, "frames");
    await taste(sb, ["reindex"]);
    for (let i = 0; i < 60; i++) {
      const warm = i < 42;
      const fm = {
        lightwell: 1,
        uid: ulid(1_760_000_000_000 + i),
        title: `filler ${i}`,
        title_by: "auto",
        type: "image",
        state: "fixed",
        captured_at: `2026-03-${String(1 + (i % 28)).padStart(2, "0")}T10:00:00+00:00`,
        captured_via: "import",
        tags: warm ? ["warm", "paper"] : ["paper"],
        cloud: "off",
        enrich: { version: 1, done: true, stages: {} },
      };
      expect(validateFrame(fm)).toEqual([]);
      writeFileSync(join(dir, `2026-03-${String(1 + (i % 28)).padStart(2, "0")}-filler-${i}.md`), serializeFrame(fm, `# filler ${i}\n`));
    }
    await taste(sb, ["reindex"]);
    const a = await addFixture(sb, "dusk-grain.png");
    const fm = await getFrame(sb, a.uid);
    const tags: string[] = fm.tags ?? [];
    expect(fm.mood).toContain("warm");
    for (const m of fm.mood) expect(tags, m).not.toContain(m);
    expect(tags).not.toContain("paper");
    for (const t of tags) expect(fm.tags_why[t], t).toBeTruthy();
    expect((await taste(sb, ["get", a.uid, "--json"])).code).toBe(0);
  }, 60_000);

  test.skipIf(!hasMagick || !hasVision)("owner tags survive a re-run and keep their place", async () => {
    const a = await addFixture(sb, "rose-flat.png");
    await taste(sb, ["tag", a.uid, "+card", "+rose"]);
    await taste(sb, ["enrich", "--uid", a.uid, "--stage", "tags,summary", "--json"], { env: withVision });
    const fm = await getFrame(sb, a.uid);
    expect(fm.tags_owner).toEqual(["card", "rose"]);
    expect(fm.tags.slice(0, 2)).toEqual(["card", "rose"]);
    expect(fm.tags.length).toBeLessThanOrEqual(7);
    expect(Object.keys(fm.tags_why ?? {})).not.toContain("card");
  }, 60_000);
});
