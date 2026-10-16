// @dr DR-09, DR-26
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrameText, serializeFrame } from "../../src/core/frame.ts";
import { acquireLock, findPending } from "../../src/enrich/queue.ts";
import { verdictOf } from "../../src/enrich/pipeline.ts";
import { addFixture, getFrame, hasMagick, hasVision, media, withVision } from "../enrich-helpers.ts";
import { fixture, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const fast = { ...withVision, TASTE_TEST_BACKOFF_MS: "1" };
const run = (args: string[], env: Record<string, string> = {}) => taste(sb, args, { env: { ...fast, ...env } });
const addLatent = async (name: string) => (await taste(sb, ["add", fixture(name), "--json"])).json();
const paths = () => ({ library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs });

describe.skipIf(!hasVision || !hasMagick)("enrichment queue", () => {
  test("a run killed at ocr leaves the earlier stages done, and the next run resumes at ocr", async () => {
    const { uid, id } = await addLatent("text-menu.png");
    const killed = await run(["enrich", "--uid", uid, "--json"], { TASTE_TEST_CRASH_AT: "ocr" });
    expect(killed.code).not.toBe(0);
    const mid = parseFrameText(readFileSync(join(sb.home, "frames", `${id}.md`), "utf8")).fm;
    expect(mid.enrich.stages).toEqual({ meta: "ok", thumb: "ok", palette: "ok" });
    expect(mid.state).toBe("developing");
    expect(mid.enrich.done).toBe(false);
    const thumb = join(sb.home, "assets", id, "thumb.jpg");
    const stamp = statSync(thumb).mtimeMs;

    const resumed = (await run(["enrich", "--uid", uid, "--json"])).json();
    expect(resumed.ran[0]).toBe("ocr");
    expect(resumed.ran).not.toContain("meta");
    expect(resumed.ran).not.toContain("thumb");
    expect(resumed.ran).not.toContain("palette");
    expect(resumed.done).toBe(true);
    expect(resumed.state).toBe("fixed");
    expect(statSync(thumb).mtimeMs).toBe(stamp);
    expect((await getFrame(sb, uid)).body).toContain("grainy dusk menu");
  });

  test("a stage that always fails is tried 3 times, ends as error:<reason>, and the frame is kept", async () => {
    const { uid } = await addLatent("text-menu.png");
    const r = await run(["enrich", "--uid", uid, "--json"], { TASTE_TEST_FAIL_STAGE: "ocr" });
    expect(r.code).toBe(10);
    const j = r.json();
    expect(j.attempts.ocr).toBe(3);
    expect(j.stages.ocr).toBe("error:injected-failure");
    expect(j.stages.thumb).toBe("ok");
    expect(j.stages.tags).toBe("ok");
    expect(j.done).toBe(false);
    expect(j.state).toBe("developing");
    const fm = await getFrame(sb, uid);
    expect(fm.title).toBe("text menu");
    expect(fm.palette.length).toBeGreaterThan(0);
  });

  test("a stage that fails twice and then works ends ok", async () => {
    const { uid } = await addLatent("text-menu.png");
    const j = (await run(["enrich", "--uid", uid, "--json"], { TASTE_TEST_FAIL_STAGE: "ocr:2" })).json();
    expect(j.attempts.ocr).toBe(3);
    expect(j.stages.ocr).toBe("ok");
    expect(j.state).toBe("fixed");
  });

  test("errors are left alone by a plain drain and retried by --missing and by reindex --enrich-missing", async () => {
    const { uid } = await addLatent("text-menu.png");
    await run(["enrich", "--uid", uid, "--json"], { TASTE_TEST_FAIL_STAGE: "ocr" });
    const plain = (await run(["enrich", "--drain", "--json"])).json();
    expect(plain.processed).toBe(0);
    const re = (await run(["reindex", "--enrich-missing", "--json"])).json();
    expect(re.enrich_missing).toBe(1);
    const fm = await getFrame(sb, uid);
    expect(fm.enrich.stages.ocr).toBe("ok");
    expect(fm.state).toBe("fixed");
  });

  test("when every stage fails the frame is failed, listed as failed, and still on disk", async () => {
    const { uid } = await addLatent("text-menu.png");
    const j = (await run(["enrich", "--uid", uid, "--json"], { TASTE_TEST_FAIL_STAGE: "*" })).json();
    expect(j.state).toBe("failed");
    expect(Object.values(j.stages as Record<string, string>).every((v) => v.startsWith("error:") || v.startsWith("skip:"))).toBe(true);
    const failed = (await run(["list", "--state", "failed", "--json"])).json();
    expect(failed.items.map((i: any) => i.uid)).toEqual([uid]);
  });

  test("a frame written by an older enrichment version runs every stage again", async () => {
    const a = await addFixture(sb, "rose-flat.png");
    const text = readFileSync(a.file, "utf8");
    const { fm, body } = parseFrameText(text);
    fm.enrich = { ...fm.enrich, version: 0 };
    writeFileSync(a.file, serializeFrame(fm, body));
    expect(findPending(paths(), "normal").map((p) => p.file)).toEqual([a.file]);
    const d = (await run(["enrich", "--drain", "--json"])).json();
    expect(d.processed).toBe(1);
    expect(d.items[0].stages.meta).toBe("ok");
    const after = parseFrameText(readFileSync(a.file, "utf8")).fm;
    expect(after.enrich.version).toBe(1);
    expect(after.enrich.done).toBe(true);
    expect(findPending(paths(), "normal")).toEqual([]);
  });

  test("drain handles every waiting frame newest first, then has nothing left", async () => {
    for (const f of ["dusk-grain.png", "cool-clean.png", "rose-flat.png"]) await addLatent(f);
    expect(findPending(paths(), "normal")).toHaveLength(3);
    const d = (await run(["enrich", "--drain", "--json"])).json();
    expect(d.processed).toBe(3);
    expect(d.fixed).toBe(3);
    expect(d.errors).toEqual([]);
    expect((await run(["enrich", "--drain", "--json"])).json().processed).toBe(0);
    const list = (await run(["list", "--json"])).json().items;
    expect(list.every((i: any) => i.state === "fixed" && i.enrich.done === true)).toBe(true);
    const idx = readFileSync(join(sb.home, "INDEX.md"), "utf8");
    expect(idx).toContain("rose flat");
  });

  test("a second drain refuses to start while one is running, and a dead lock is taken over", async () => {
    await addLatent("rose-flat.png");
    writeFileSync(join(sb.state, "enrich.lock"), String(process.pid));
    const blocked = await run(["enrich", "--drain", "--json"]);
    expect(blocked.code).toBe(7);
    expect(blocked.stderr).toContain("another enrichment run is active");
    writeFileSync(join(sb.state, "enrich.lock"), "999999");
    const ok = await run(["enrich", "--drain", "--json"]);
    expect(ok.code).toBe(0);
    expect(ok.json().processed).toBe(1);
    expect(() => acquireLock(paths())()).not.toThrow();
  });

  test("the daemon-side verdict: fixed needs every stage ok or skipped, a missing tool keeps developing", () => {
    const plan = ["meta", "thumb"];
    expect(verdictOf({ meta: "ok" }, plan)).toEqual({ done: false, state: "developing" });
    expect(verdictOf({ meta: "ok", thumb: "skip:not-visual" }, plan)).toEqual({ done: true, state: "fixed" });
    expect(verdictOf({ meta: "ok", thumb: "skip:missing-magick" }, plan)).toEqual({ done: true, state: "developing" });
    expect(verdictOf({ meta: "ok", thumb: "error:x" }, plan)).toEqual({ done: false, state: "developing" });
    expect(verdictOf({ meta: "error:x", thumb: "error:y" }, plan)).toEqual({ done: false, state: "failed" });
    expect(verdictOf({ meta: "skip:a", thumb: "error:y" }, plan)).toEqual({ done: false, state: "failed" });
  });

  test("owner edits made while enrichment runs survive the stage writes", async () => {
    const { uid, id } = await addLatent("rose-flat.png");
    await taste(sb, ["note", uid, "kept for the card idea"]);
    await taste(sb, ["tag", uid, "+card"]);
    await run(["enrich", "--uid", uid, "--json"]);
    const fm = parseFrameText(readFileSync(join(sb.home, "frames", `${id}.md`), "utf8")).fm;
    expect(fm.note).toBe("kept for the card idea");
    expect(fm.tags_owner).toEqual(["card"]);
    expect(fm.tags[0]).toBe("card");
    expect(media("images", "rose-flat.png")).toBeTruthy();
  });
});
