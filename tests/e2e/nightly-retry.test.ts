// @dr DR-09
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFrameFile } from "../../src/core/frame.ts";
import type { Enricher } from "../../src/core/enrich-iface.ts";
import { runNightly } from "../../src/daemon/timers.ts";
import { readEvents } from "../../src/events.ts";
import { startTestDaemon, type TestDaemon } from "../daemon-helpers.ts";
import { sandbox, type Sandbox } from "../helpers.ts";
import { seedFrame, type Seeded } from "../seed-helpers.ts";

let sb: Sandbox;
let td: TestDaemon | null = null;
beforeEach(() => void (sb = sandbox()));
afterEach(async () => {
  await td?.stop();
  td = null;
  sb.cleanup();
});

type Outcome = { done: boolean; state: string; failed: boolean };

function stuckFrame(title: string, state = "developing"): Seeded {
  return seedFrame(td!.paths, { title, fm: { state, enrich: { version: 1, done: false, stages: { ocr: "error:vision-exit-1" } } } });
}

async function daemonWith(outcome: () => Outcome, frames: () => string[]): Promise<{ retried: string[] }> {
  const retried: string[] = [];
  const enricher: Enricher = {
    name: "fake",
    enrich: async () => {},
    stuck: () => frames(),
    retry: async (_p, rel) => {
      retried.push(rel);
      return outcome();
    },
  };
  td = await startTestDaemon(sb, { enricher, background: false });
  return { retried };
}

const countsFile = () => join(sb.state, "nightly-retries.json");
const state = (): { counts: Record<string, number>; gave_up: string[] } => JSON.parse(readFileSync(countsFile(), "utf8"));
const counts = (): Record<string, number> => state().counts;

describe("nightly retry of frames that stay developing", () => {
  test("tried again every night; after the third failed night the frame is kept as fixed with what it has", async () => {
    let rel = "";
    const ctl = await daemonWith(() => ({ done: false, state: "developing", failed: true }), () => [rel]);
    const f = stuckFrame("Stuck on OCR");
    rel = f.rel;
    td!.handle.d.indexRel(rel);

    const one = await runNightly(td!.handle.d, true);
    expect(one).toMatchObject({ ran: true, retried: 1, gaveUp: 0 });
    expect(counts()).toEqual({ [f.uid]: 1 });
    expect(readFrameFile(f.file).fm.state).toBe("developing");

    expect(await runNightly(td!.handle.d, true)).toMatchObject({ retried: 1, gaveUp: 0 });
    expect(counts()).toEqual({ [f.uid]: 2 });
    expect(readFrameFile(f.file).fm.state).toBe("developing");

    const three = await runNightly(td!.handle.d, true);
    expect(three).toMatchObject({ retried: 1, gaveUp: 1 });
    const { fm } = readFrameFile(f.file);
    expect(fm.state).toBe("fixed");
    expect(fm.enrich.done).toBe(true);
    expect(fm.enrich.stages.ocr).toBe("error:vision-exit-1");
    expect(counts()).toEqual({});
    expect(state().gave_up).toEqual([f.uid]);
    expect(ctl.retried).toEqual([rel, rel, rel]);
    expect(await runNightly(td!.handle.d, true)).toMatchObject({ retried: 0, gaveUp: 0 });
    expect(readFrameFile(f.file).fm.state).toBe("fixed");
    expect(state().gave_up).toEqual([f.uid]);
    expect(ctl.retried).toHaveLength(3);
    expect(readEvents(td!.paths).some((e) => e.e === "enrich_gave_up" && e.uid === f.uid && e.nights === 3)).toBe(true);
    const row = td!.handle.d.db.query("SELECT state, enrich_done FROM frames WHERE uid = ?").get(f.uid) as { state: string; enrich_done: number };
    expect(row).toEqual({ state: "fixed", enrich_done: 1 });
  });

  test("a frame that finishes on a later night starts from zero, and a failed frame is never relabelled fixed", async () => {
    let outcome: Outcome = { done: false, state: "developing", failed: true };
    let rels: string[] = [];
    await daemonWith(() => outcome, () => rels);
    const a = stuckFrame("Recovers");
    const b = stuckFrame("Wholly failed", "failed");
    rels = [a.rel, b.rel];
    td!.handle.d.indexRel(a.rel);
    td!.handle.d.indexRel(b.rel);

    await runNightly(td!.handle.d, true);
    expect(counts()).toEqual({ [a.uid]: 1, [b.uid]: 1 });
    outcome = { done: true, state: "fixed", failed: false };
    expect(await runNightly(td!.handle.d, true)).toMatchObject({ retried: 2, gaveUp: 0 });
    expect(counts()).toEqual({});

    outcome = { done: false, state: "failed", failed: true };
    for (let i = 0; i < 4; i++) await runNightly(td!.handle.d, true);
    expect(readFrameFile(a.file).fm.state).toBe("developing");
    expect(readFrameFile(b.file).fm.state).toBe("failed");
    expect(counts()).toEqual({});
  });

  test("with the real pipeline: a stage that keeps failing is retried each night and then given up on", async () => {
    const stages = { meta: "ok", thumb: "ok", palette: "ok", ocr: "error:vision-exit-1", labels: "ok", vector: "ok", transcript: "skip:not-audio", tags: "ok", summary: "ok" };
    const { defaultEnricher } = await import("../../src/daemon/enricher.ts");
    td = await startTestDaemon(sb, { enricher: defaultEnricher(), background: false });
    const f = seedFrame(td.paths, { title: "Real stuck frame", fm: { state: "developing", enrich: { version: 1, done: false, stages } } });
    td.handle.d.indexRel(f.rel);
    const before = process.env.TASTE_TEST_FAIL_STAGE;
    process.env.TASTE_TEST_FAIL_STAGE = "ocr";
    try {
      expect(await runNightly(td.handle.d, true)).toMatchObject({ retried: 1, gaveUp: 0 });
      expect(readFrameFile(f.file).fm.enrich.stages.ocr).toStartWith("error:");
      expect(readFrameFile(f.file).fm.state).toBe("developing");
      await runNightly(td.handle.d, true);
      expect(await runNightly(td.handle.d, true)).toMatchObject({ retried: 1, gaveUp: 1 });
      expect(readFrameFile(f.file).fm.state).toBe("fixed");
      expect(await runNightly(td.handle.d, true)).toMatchObject({ retried: 0, gaveUp: 0 });
      expect(readFrameFile(f.file).fm.state).toBe("fixed");
    } finally {
      if (before === undefined) delete process.env.TASTE_TEST_FAIL_STAGE;
      else process.env.TASTE_TEST_FAIL_STAGE = before;
    }
  }, 60_000);

  test("it runs once a day: a second call the same day does nothing, and a daemon without a retry hook is left alone", async () => {
    let calls = 0;
    await daemonWith(() => {
      calls++;
      return { done: true, state: "fixed", failed: false };
    }, () => ["frames/none.md"]);
    td!.handle.d.now = () => new Date(2026, 9, 1, 4, 0, 0);
    const first = await runNightly(td!.handle.d);
    expect(first.ran).toBe(true);
    expect((await runNightly(td!.handle.d)).ran).toBe(false);
    expect(calls).toBe(0);
    await td!.stop();

    td = await startTestDaemon(sb, { enricher: null, background: false });
    expect(await runNightly(td.handle.d, true)).toMatchObject({ ran: true, retried: 0, gaveUp: 0 });
  });
});
