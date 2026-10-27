// @dr DR-15, DR-17, DR-18, DR-33
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openDb } from "../../src/cache/db.ts";
import { applyDaemonPatch, mergeDaemonPatch } from "../../src/core/merge.ts";
import { parseFrameText, serializeFrame } from "../../src/core/frame.ts";
import { parseDoc } from "../../src/core/frontmatter.ts";
import { validateFrame, validateStrip, type FM } from "../../src/core/schema.ts";
import { computeVocab, ownerVocabulary } from "../../src/core/vocabulary.ts";
import { fixture, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const read = (file: string) => parseFrameText(readFileSync(file, "utf8"));

async function addRose() {
  const r = (await taste(sb, ["add", fixture("rose-flat.png"), "--json"])).json();
  return { uid: r.uid as string, file: r.path as string, id: r.id as string };
}

function setFm(file: string, patch: FM): void {
  const doc = read(file);
  writeFileSync(file, serializeFrame({ ...doc.fm, ...patch }, doc.body));
}

describe("tags", () => {
  test("owner tags are written to tags_owner and tags", async () => {
    const { uid, file } = await addRose();
    const r = await taste(sb, ["tag", uid, "+card", "+rose"]);
    expect(r.code).toBe(0);
    const text = readFileSync(file, "utf8");
    expect(text).toContain("\ntags_owner: [card, rose]\n");
    expect(text).toContain("\ntags: [card, rose]\n");
    expect(validateFrame(read(file).fm)).toEqual([]);
  });

  test("tags are lowercased and must be 1 to 3 words", async () => {
    const { uid, file } = await addRose();
    await taste(sb, ["tag", uid, "+Dusty ROSE"]);
    expect(read(file).fm.tags_owner).toEqual(["dusty rose"]);
    expect((await taste(sb, ["tag", uid, "+one two three four"])).code).toBe(2);
    expect((await taste(sb, ["tag", uid, "bare"])).code).toBe(2);
    expect((await taste(sb, ["tag", uid])).code).toBe(2);
  });

  test("owner tags take slots from auto tags, and the total stays at 7", async () => {
    const { uid, file } = await addRose();
    const auto = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"];
    setFm(file, { tags: auto, tags_why: Object.fromEntries(auto.map((t) => [t, `label ${t}`])) });
    await taste(sb, ["tag", uid, "+mine", "+yours"]);
    const fm = read(file).fm;
    expect(fm.tags).toEqual(["mine", "yours", "a1", "a2", "a3", "a4", "a5"]);
    expect(Object.keys(fm.tags_why).sort()).toEqual(["a1", "a2", "a3", "a4", "a5"]);
    expect(validateFrame(fm)).toEqual([]);
  });

  test("an 8th owner tag exits 7 and leaves the file alone", async () => {
    const { uid, file } = await addRose();
    for (const t of ["t1", "t2", "t3", "t4", "t5", "t6", "t7"]) expect((await taste(sb, ["tag", uid, `+${t}`])).code).toBe(0);
    const before = readFileSync(file, "utf8");
    const r = await taste(sb, ["tag", uid, "+t8"]);
    expect(r.code).toBe(7);
    expect(r.stderr).toContain("already yours");
    expect(readFileSync(file, "utf8")).toBe(before);
    expect((await taste(sb, ["tag", uid, "-t7", "+t8"])).code).toBe(0);
    expect(read(file).fm.tags_owner).toEqual(["t1", "t2", "t3", "t4", "t5", "t6", "t8"]);
  });

  test("removing an auto tag is remembered; adding it back as an owner tag forgets that", async () => {
    const { uid, file } = await addRose();
    setFm(file, { tags: ["dusk", "polygon"], tags_why: { dusk: "mood word", polygon: "vision label: polygon 0.71" } });
    await taste(sb, ["tag", uid, "-polygon"]);
    let fm = read(file).fm;
    expect(fm.tags).toEqual(["dusk"]);
    expect(fm.tags_removed).toEqual(["polygon"]);
    expect(fm.tags_why).toEqual({ dusk: "mood word" });
    await taste(sb, ["tag", uid, "+polygon"]);
    fm = read(file).fm;
    expect(fm.tags_owner).toEqual(["polygon"]);
    expect(fm.tags_removed).toBeUndefined();
    expect(fm.tags).toEqual(["polygon", "dusk"]);
  });

  test("the edit is visible to search and to the vocabulary at once", async () => {
    const { uid } = await addRose();
    await taste(sb, ["tag", uid, "+terracotta"]);
    await taste(sb, ["note", uid, "a flat card with a white panel"]);
    expect((await taste(sb, ["search", "terracotta", "--json"])).json().results.length).toBe(1);
    expect((await taste(sb, ["search", "panel", "--json"])).json().results.length).toBe(1);
    const db = openDb({ library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs });
    expect(db.query("SELECT owner FROM vocab WHERE term = 'terracotta'").get()).toEqual({ owner: 1 });
    expect(ownerVocabulary(db).has("terracotta")).toBe(true);
    db.close();
  });
});

describe("strips", () => {
  test("strip lists, strip files and sticky removals", async () => {
    const { uid, file } = await addRose();
    const r = await taste(sb, ["strip", uid, "+Dusk and Grain", "+quiet"]);
    expect(r.code).toBe(0);
    expect(read(file).fm.strips).toEqual(["dusk-and-grain", "quiet"]);
    const strip = parseDoc(readFileSync(join(sb.home, "strips", "dusk-and-grain.md"), "utf8"));
    expect(validateStrip(strip.data)).toEqual([]);
    expect(strip.data.title).toBe("Dusk and Grain");
    expect(strip.data.pinned).toBe(false);
    expect(strip.data.by).toBe("owner");

    await taste(sb, ["strip", uid, "-quiet"]);
    const fm = read(file).fm;
    expect(fm.strips).toEqual(["dusk-and-grain"]);
    expect(fm.strips_removed).toEqual(["quiet"]);
    expect(mergeDaemonPatch(fm, { strips: ["dusk-and-grain", "quiet", "new-auto"] }).strips).toEqual(["dusk-and-grain", "new-auto"]);
    expect((await taste(sb, ["strip", uid])).code).toBe(2);
  });

  test("pin, order and unpin", async () => {
    const { uid } = await addRose();
    await taste(sb, ["strip", uid, "+one", "+two"]);
    expect((await taste(sb, ["pin", "one", "--json"])).json()).toMatchObject({ slug: "one", pinned: true });
    const two = (await taste(sb, ["pin", "two", "--order", "9", "--json"])).json();
    expect(two.order).toBe(9);
    const pinned = (await taste(sb, ["list", "--ledge", "pinned", "--json"])).json().items;
    expect(pinned.map((i: any) => i.uid)).toEqual([uid]);
    await taste(sb, ["pin", "one", "--off"]);
    await taste(sb, ["pin", "two", "--off"]);
    expect((await taste(sb, ["list", "--ledge", "pinned", "--json"])).json().items).toEqual([]);
    expect((await taste(sb, ["list", "--strip", "two", "--json"])).json().items.length).toBe(1);
    expect((await taste(sb, ["pin"])).code).toBe(2);
  });
});

describe("notes and feedback", () => {
  test("note sets, prints and clears", async () => {
    const { uid, file } = await addRose();
    await taste(sb, ["note", uid, "dusty", "rose", "with", "a white panel"]);
    expect(read(file).fm.note).toBe("dusty rose with a white panel");
    expect((await taste(sb, ["note", uid])).stdout.trim()).toBe("dusty rose with a white panel");
    await taste(sb, ["note", uid, ""]);
    expect(read(file).fm.note).toBeUndefined();
  });

  test("feedback counters and the last timestamp", async () => {
    const { uid, file } = await addRose();
    await taste(sb, ["feedback", uid, "used"]);
    await taste(sb, ["feedback", uid, "used"]);
    const r = await taste(sb, ["feedback", uid, "not-this", "--json"]);
    expect(r.json().feedback).toMatchObject({ used: 2, not_this: 1 });
    const fb = read(file).fm.feedback;
    expect(fb.last).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    expect(validateFrame(read(file).fm)).toEqual([]);
    expect((await taste(sb, ["feedback", uid, "maybe"])).code).toBe(2);
    expect((await taste(sb, ["feedback", "01ARZ3NDEKTSV4RRFFQ69G5FAV", "used"])).code).toBe(3);
  });

  test("used feedback lifts the ranking of a tie", async () => {
    const a = (await taste(sb, ["add", "--text", "dusk poster", "--title", "dusk a", "--json"])).json();
    const b = (await taste(sb, ["add", "--text", "dusk poster two", "--title", "dusk b", "--json"])).json();
    await taste(sb, ["feedback", a.uid, "not-this"]);
    await taste(sb, ["feedback", b.uid, "used"]);
    const res = (await taste(sb, ["search", "dusk", "--json"])).json().results;
    expect(res[0].uid).toBe(b.uid);
    expect(res[0].why).toContain("used 1x");
  });
});

describe("daemon re-merge keeps owner values", () => {
  const owned: FM = {
    lightwell: 1,
    uid: "01K6GZ4Q8V3M2N4P5R6S7T8V9W",
    title: "My own title",
    title_by: "owner",
    type: "image",
    state: "latent",
    captured_at: "2026-07-02T19:37:04+01:00",
    captured_via: "cli",
    source: { url: "https://example.com/x", app: null, context: "saved while playing" },
    note: "my pencil note",
    for: "fox",
    tags: ["mine", "auto1"],
    tags_owner: ["mine"],
    tags_removed: ["junk"],
    strips: ["kept"],
    strips_removed: ["nope"],
    cloud: "on",
    enrich: { version: 1, done: false, stages: {} },
  };
  const enrichment: FM = {
    uid: "SHOULDNOTCHANGE",
    title: "Auto title",
    title_by: "auto",
    state: "developing",
    captured_at: "1999-01-01T00:00:00+00:00",
    source: { url: "https://example.com/x", app: "Safari", context: "daemon guess" },
    note: "daemon note",
    for: "other",
    palette: ["#2a1f2e", "#d9a066"],
    palette_names: ["aubergine", "ochre"],
    light: { temperature: 0.7, brightness: 0.4, grain: 0.5, saturation: 0.4 },
    mood: ["grainy", "dusk", "warm"],
    tags: ["auto1", "junk", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "mine"],
    tags_owner: [],
    tags_why: { auto1: "vision label", junk: "vision label", mine: "mood word", a2: "x" },
    strips: ["kept", "nope", "auto-strip"],
    summary: "Image; dusk palette",
    cloud: "returned",
    enrich: { version: 1, done: true, stages: { palette: "ok" } },
  };

  test("owner keys survive, daemon keys land", () => {
    const merged = mergeDaemonPatch(owned, enrichment);
    expect(merged.uid).toBe(owned.uid);
    expect(merged.captured_at).toBe(owned.captured_at);
    expect(merged.title).toBe("My own title");
    expect(merged.title_by).toBe("owner");
    expect(merged.note).toBe("my pencil note");
    expect(merged.for).toBe("fox");
    expect(merged.source).toEqual({ url: "https://example.com/x", app: "Safari", context: "saved while playing" });
    expect(merged.tags_owner).toEqual(["mine"]);
    expect(merged.tags_removed).toEqual(["junk"]);
    expect(merged.strips_removed).toEqual(["nope"]);
    expect(merged.tags).toEqual(["mine", "auto1", "a2", "a3", "a4", "a5", "a6"]);
    expect(merged.tags_why).toEqual({ auto1: "vision label", a2: "x" });
    expect(merged.strips).toEqual(["kept", "auto-strip"]);
    expect(merged.palette).toEqual(["#2a1f2e", "#d9a066"]);
    expect(merged.mood).toEqual(["grainy", "dusk", "warm"]);
    expect(merged.summary).toBe("Image; dusk palette");
    expect(merged.state).toBe("developing");
    expect(merged.cloud).toBe("returned");
    expect(merged.enrich.done).toBe(true);
    expect(validateFrame(merged)).toEqual([]);
  });

  test("an auto title is replaced by a newer auto title, an owner title never", () => {
    const auto = { ...owned, title: "old auto", title_by: "auto" };
    expect(mergeDaemonPatch(auto, enrichment).title).toBe("Auto title");
    expect(mergeDaemonPatch(owned, enrichment).title).toBe("My own title");
  });

  test("cloud stays off unless the owner turned it on", () => {
    expect(mergeDaemonPatch({ ...owned, cloud: "off" }, { cloud: "sent" }).cloud).toBe("off");
    expect(mergeDaemonPatch({ ...owned, cloud: "on" }, { cloud: "sent" }).cloud).toBe("sent");
  });

  test("the daemon can revert its own sent back to on, but never off straight to on", () => {
    expect(mergeDaemonPatch({ ...owned, cloud: "sent" }, { cloud: "on" }).cloud).toBe("on");
    expect(mergeDaemonPatch({ ...owned, cloud: "off" }, { cloud: "on" }).cloud).toBe("off");
    expect(mergeDaemonPatch({ ...owned, cloud: "returned" }, { cloud: "on" }).cloud).toBe("returned");
  });

  test("applyDaemonPatch re-reads the file, so an edit made after the enrichment started is kept", async () => {
    const { uid, file } = await addRose();
    await taste(sb, ["note", uid, "first note"]);
    // The enrichment run started earlier and only now writes its result.
    await taste(sb, ["tag", uid, "+owner tag"]);
    await taste(sb, ["note", uid, "second note"]);
    applyDaemonPatch(file, { palette: ["#c48a8f"], tags: ["auto"], enrich: { version: 1, done: true, stages: { palette: "ok" } } });
    const fm = read(file).fm;
    expect(fm.note).toBe("second note");
    expect(fm.tags).toEqual(["owner tag", "auto"]);
    expect(fm.palette).toEqual(["#c48a8f"]);
    expect(fm.tags_owner).toEqual(["owner tag"]);
  });
});

describe("vocabulary", () => {
  test("counts owner, auto and overridden terms", () => {
    const v = computeVocab([
      { tags: ["dusk", "warm"], tags_owner: ["dusk"], tags_removed: [] },
      { tags: ["warm", "x"], tags_owner: [], tags_removed: ["dusk"] },
    ]);
    expect(v.get("dusk")).toEqual({ owner: 1, auto: 0, overridden: 1 });
    expect(v.get("warm")).toEqual({ owner: 0, auto: 2, overridden: 0 });
    expect(v.get("x")).toEqual({ owner: 0, auto: 1, overridden: 0 });
  });
});
