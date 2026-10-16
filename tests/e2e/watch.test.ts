// @dr DR-10, DR-17, DR-03
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrameText, readFrameFile } from "../../src/core/frame.ts";
import { applyDaemonPatch, applyDaemonPatchWhenQuiet, waitForQuiet } from "../../src/core/merge.ts";
import { startTestDaemon, type TestDaemon } from "../daemon-helpers.ts";
import { fixture, ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
let td: TestDaemon;

beforeEach(async () => {
  sb = sandbox();
  td = await startTestDaemon(sb);
});
afterEach(async () => {
  await td.stop();
  sb.cleanup();
});

async function until<T>(what: string, ms: number, probe: () => Promise<T | null | false> | T | null | false): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await Bun.sleep(25);
  }
}

describe("watching the library", () => {
  test("an external write to note: reaches the API and the search index within 2 seconds", async () => {
    const f = seedFrame(td.paths, { title: "Edited elsewhere", fm: { note: "before" }, daysAgo: 1 });
    td.handle.d.syncIfStale(0);
    expect((await td.get(`/api/clips/${f.uid}`)).json().note).toBe("before");

    const t0 = Date.now();
    const text = readFileSync(f.file, "utf8").replace('note: "before"', 'note: "quokka marmalade evenings"');
    writeFileSync(f.file, text);
    const seen = await until("the new note in /api/clips", 2000, async () => {
      const c = (await td.get(`/api/clips/${f.uid}`)).json();
      return c.note === "quokka marmalade evenings" ? c : null;
    });
    expect(seen.note).toBe("quokka marmalade evenings");
    const hit = await until("the note in /api/search", 2000, async () => {
      const r = (await td.get("/api/search?q=quokka")).json().results as Array<{ uid: string }>;
      return r.some((x) => x.uid === f.uid) ? true : null;
    });
    expect(hit).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2500);
  });

  test("a frame file added or removed outside Lightwell shows up in and leaves the cache", async () => {
    const f = seedFrame(td.paths, { title: "Dropped by hand", fm: { mood: ["dusk", "warm"] } });
    await until("the new frame in /api/clips", 2500, async () => ((await td.get("/api/clips?limit=100")).json().items.some((i: any) => i.uid === f.uid) ? true : null));
    rmSync(f.file);
    await until("the removed frame to leave /api/clips", 2500, async () => ((await td.get("/api/clips?limit=100")).json().items.every((i: any) => i.uid !== f.uid) ? true : null));
  });

  test("a file dropped in inbox/ becomes a frame within 3 seconds and leaves the inbox", async () => {
    const inbox = join(sb.home, "inbox");
    copyFileSync(fixture("rose-flat.png"), join(inbox, "Rose Flat.png"));
    const frame = await until("a frame from the dropped file", 3000, async () => {
      const items = (await td.get("/api/clips?limit=100")).json().items as any[];
      return items.find((i) => i.title === "Rose Flat") ?? null;
    });
    expect(frame.captured_via).toBe("drop");
    expect(frame.type).toBe("image");
    expect(readdirSync(inbox)).toEqual([]);
    expect(existsSync(join(sb.home, "assets", frame.id, "original.png"))).toBe(true);
  });

  test("dropped folders are ingested file by file, hidden files and partial downloads wait or stay", async () => {
    const inbox = join(sb.home, "inbox");
    const folder = join(inbox, "pack");
    mkdirSync(folder, { recursive: true });
    copyFileSync(fixture("night.png"), join(folder, "a.png"));
    copyFileSync(fixture("vivid.png"), join(folder, "b.png"));
    writeFileSync(join(folder, ".DS_Store"), "x");
    writeFileSync(join(inbox, "half.png.crdownload"), "partial");
    await until("both folder images", 3500, async () => ((await td.get("/api/clips?limit=100")).json().items.length === 2 ? true : null));
    await until("the folder to be removed", 3000, () => !existsSync(folder));
    expect(existsSync(join(inbox, "half.png.crdownload"))).toBe(true);
    expect(readdirSync(inbox)).toEqual(["half.png.crdownload"]);
    renameSync(join(inbox, "half.png.crdownload"), join(inbox, "half.png"));
    copyFileSync(fixture("cool-clean.png"), join(inbox, "half.png"));
    await until("the finished download", 3000, async () => ((await td.get("/api/clips?limit=100")).json().items.some((i: any) => i.title === "half") ? true : null));
  });

  test("a file still growing is left alone until its size settles", async () => {
    const inbox = join(sb.home, "inbox");
    const target = join(inbox, "slow.png");
    const png = readFileSync(fixture("dusk-grain.png"));
    const step = Math.ceil(png.length / 6);
    for (let at = 0; at < png.length; at += step) {
      writeFileSync(target, png.subarray(0, Math.min(png.length, at + step)));
      await Bun.sleep(150);
      if (at + step < png.length) {
        expect(existsSync(target)).toBe(true);
        expect((await td.get("/api/clips?limit=100")).json().items).toHaveLength(0);
      }
    }
    const frame = await until("the whole file as one frame", 3000, async () => {
      const items = (await td.get("/api/clips?limit=100")).json().items as any[];
      return items.find((i) => i.title === "slow") ?? null;
    });
    expect(readFileSync(join(sb.home, "assets", frame.id, "original.png")).equals(png)).toBe(true);
  });
});

describe("the worker hands frames to the enricher", () => {
  test("frames kept by another process (taste add) are picked up, after the quiet window", async () => {
    await td.stop();
    const seen: Array<{ rel: string; at: number }> = [];
    const quiet = process.env.TASTE_QUIET_MS;
    process.env.TASTE_QUIET_MS = "400";
    try {
      td = await startTestDaemon(sb, { enricher: { name: "stub", enrich: async (_p, rel) => void seen.push({ rel, at: Date.now() }) } });
      const t0 = Date.now();
      const added = await taste(sb, ["add", "--text", "kept from the terminal", "--json"]);
      expect(added.code).toBe(0);
      const rel = `frames/${added.json().id}.md`;
      await until("the enricher to be called", 4000, () => seen.find((s) => s.rel === rel) ?? null);
      expect(seen.find((s) => s.rel === rel)!.at - t0).toBeGreaterThanOrEqual(350);
    } finally {
      if (quiet === undefined) delete process.env.TASTE_QUIET_MS;
      else process.env.TASTE_QUIET_MS = quiet;
    }
  });
});

describe("owner edits are never lost to the daemon (risk A12)", () => {
  // The lock folder follows TASTE_STATE, so this process must use the same one as the child it races against.
  let outerState: string | undefined;
  beforeEach(() => {
    outerState = process.env.TASTE_STATE;
    process.env.TASTE_STATE = sb.state;
  });
  afterEach(() => {
    if (outerState === undefined) delete process.env.TASTE_STATE;
    else process.env.TASTE_STATE = outerState;
  });

  const ownerChild = (file: string, mode: "lightwell" | "editor", seed: number) =>
    Bun.spawn([process.execPath, join(ROOT, "tests", "e2e", "helpers", "owner-writer.ts"), file, "100", mode, String(seed)], { cwd: ROOT, env: { ...process.env, ...sb.env }, stdout: "ignore", stderr: "pipe" });
  const tokens = (n: number) => Array.from({ length: n }, (_, i) => String(i)).join(" ");

  test("100 locked owner edits interleaved with daemon re-merges lose nothing", async () => {
    const f = seedFrame(td.paths, { title: "Race one", fm: { note: "start", palette: ["#2a1f2e"], mood: ["dusk", "warm"] } });
    const child = ownerChild(f.file, "lightwell", 1);
    let merges = 0;
    while (child.exitCode === null || merges < 100) {
      applyDaemonPatch(f.file, { summary: `daemon pass ${merges}`, palette: ["#d9a066", "#2a1f2e"], mood: ["warm", "soft"], title: "daemon title" });
      merges++;
      if (merges > 5000) break;
    }
    expect(await child.exited).toBe(0);
    const fm = parseFrameText(readFileSync(f.file, "utf8")).fm;
    expect(fm.note).toBe(`start ${tokens(100)}`);
    expect(fm.summary).toBe(`daemon pass ${merges - 1}`);
    expect(fm.palette).toEqual(["#d9a066", "#2a1f2e"]);
    expect(merges).toBeGreaterThanOrEqual(100);
  }, 60_000);

  test("an outside editor saving 100 times while the daemon waits its turn loses nothing", async () => {
    const quiet = process.env.TASTE_QUIET_MS;
    process.env.TASTE_QUIET_MS = "40";
    try {
      const f = seedFrame(td.paths, { title: "Race two", fm: { note: "start" } });
      const child = ownerChild(f.file, "editor", 2);
      for (let j = 0; j < 100; j++) {
        await applyDaemonPatchWhenQuiet(f.file, { summary: `daemon pass ${j}`, mood: ["warm", "soft"] });
        if (j % 10 === 0) await Bun.sleep(1);
      }
      expect(await child.exited).toBe(0);
      const fm = readFrameFile(f.file).fm;
      expect(fm.note).toBe(`start ${tokens(100)}`);
      expect(fm.summary).toBe("daemon pass 99");
    } finally {
      if (quiet === undefined) delete process.env.TASTE_QUIET_MS;
      else process.env.TASTE_QUIET_MS = quiet;
    }
  }, 60_000);

  test("the daemon never overwrites keys the owner holds, whatever order the writes land in", () => {
    const f = seedFrame(td.paths, { title: "Owner keys", fm: { note: "mine", for: "fox", tags_owner: ["card"], tags: ["card"], title_by: "owner" } });
    applyDaemonPatch(f.file, { note: "daemon", for: "other", tags_owner: ["x"], tags: ["auto-a"], title: "daemon title", title_by: "auto", uid: "NOPE", captured_at: "2000-01-01T00:00:00+00:00" });
    const fm = readFrameFile(f.file).fm;
    expect(fm).toMatchObject({ note: "mine", for: "fox", tags_owner: ["card"], title: "Owner keys", title_by: "owner", uid: f.uid });
    expect(fm.tags).toEqual(["card", "auto-a"]);
  });

  test("waitForQuiet waits out a fresh outside change, but not for the daemon's own write", async () => {
    const f = seedFrame(td.paths, { title: "Quiet", fm: { note: "x" } });
    const old = new Date(Date.now() - 10_000);
    utimesSync(f.file, old, old);
    let t0 = Date.now();
    await waitForQuiet(f.file, { quietMs: 300 });
    expect(Date.now() - t0).toBeLessThan(100);

    writeFileSync(f.file, readFileSync(f.file, "utf8"));
    t0 = Date.now();
    await waitForQuiet(f.file, { quietMs: 300 });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);

    applyDaemonPatch(f.file, { summary: "own write" });
    t0 = Date.now();
    await waitForQuiet(f.file, { quietMs: 300 });
    expect(Date.now() - t0).toBeLessThan(100);

    writeFileSync(f.file, readFileSync(f.file, "utf8"));
    t0 = Date.now();
    await waitForQuiet(f.file, { quietMs: 5000, maxWaitMs: 200 });
    expect(Date.now() - t0).toBeLessThan(600);
    expect(statSync(f.file).size).toBeGreaterThan(0);
  });
});
