// @dr DR-18, DR-19
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Enricher } from "../../src/core/enrich-iface.ts";
import { parseFrameText } from "../../src/core/frame.ts";
import { createStrip } from "../../src/core/strips.ts";
import { cutFirstGroups, runNightly } from "../../src/daemon/timers.ts";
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

const idle: Enricher = { name: "fake", enrich: async () => {} };
const strips = (f: Seeded): string[] => parseFrameText(readFileSync(f.file, "utf8")).fm.strips ?? [];

function dusk(n: number, extra: Record<string, unknown> = {}): Seeded[] {
  return Array.from({ length: n }, (_, i) => seedFrame(td!.paths, { title: `dusk ${i}`, fm: { tags: ["dusk", "grain", `solo-${i}`], mood: [`m${i}a`, `m${i}b`], palette: ["#2a1f2e"], ...extra } }));
}

describe("the first groups after the first enrichment drain", () => {
  test("at 01:00, before the nightly hour, a library with frames and no groups gets its groups as soon as the worker has caught up", async () => {
    td = await startTestDaemon(sb, { enricher: idle, background: false });
    td.handle.d.now = () => new Date(2026, 9, 2, 1, 0, 0);
    const frames = dusk(5);
    td.handle.d.syncIfStale(0);
    await td.handle.worker.idle();
    td.handle.worker.wake();
    await td.handle.worker.idle();

    const listed = (await td.get("/api/strips")).json<{ items: Array<{ slug: string; by: string }> }>().items;
    expect(listed.map((s) => [s.slug, s.by])).toEqual([["dusk-and-grain", "auto"]]);
    for (const f of frames) expect(strips(f)).toEqual(["dusk-and-grain"]);
    expect((await runNightly(td.handle.d)).ran).toBe(false);
  });

  test("it waits until enrichment has caught up", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    td = await startTestDaemon(sb, { enricher: { name: "slow", enrich: async () => void (await gate) }, background: false });
    td.handle.d.now = () => new Date(2026, 9, 2, 1, 0, 0);
    dusk(4, { state: "developing", enrich: { version: 1, done: false, stages: {} } });
    td.handle.d.syncIfStale(0);
    await Bun.sleep(100);
    expect(td.handle.d.queueStatus().enrich).toBeGreaterThan(0);
    expect(cutFirstGroups(td.handle.d)).toBeNull();
    expect((await td.get("/api/strips")).json<{ items: unknown[] }>().items).toHaveLength(0);
    release();
    await td.handle.worker.idle();
    expect((await td.get("/api/strips")).json<{ items: Array<{ slug: string }> }>().items.map((s) => s.slug)).toEqual(["dusk-and-grain"]);
  });

  test("a library that already has a group is left alone, and an empty library does nothing", async () => {
    td = await startTestDaemon(sb, { enricher: idle, background: false });
    td.handle.d.now = () => new Date(2026, 9, 2, 1, 0, 0);
    expect(cutFirstGroups(td.handle.d)).toBeNull();
    createStrip(td.paths, { title: "My own group" });
    dusk(5);
    td.handle.d.syncIfStale(0);
    await td.handle.worker.idle();
    expect(cutFirstGroups(td.handle.d)).toBeNull();
    expect((await td.get("/api/strips")).json<{ items: Array<{ by: string }> }>().items.map((s) => s.by)).toEqual(["owner"]);
  });
});
