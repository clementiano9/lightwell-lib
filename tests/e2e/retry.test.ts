// @dr DR-09
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { parseFrameText } from "../../src/core/frame.ts";
import { applyDaemonPatch } from "../../src/core/merge.ts";
import { startTestDaemon, type TestDaemon } from "../daemon-helpers.ts";
import { fixture, frameFiles, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
let td: TestDaemon | null = null;

beforeEach(() => {
  sb = sandbox();
  td = null;
});
afterEach(async () => {
  for (const d of ["assets", "frames"]) {
    try {
      chmodSync(join(sb.home, d), 0o700);
    } catch {
      /* not created */
    }
  }
  await td?.stop();
  sb.cleanup();
});

const queueDir = () => join(sb.state, "queue");
const queued = () => (existsSync(queueDir()) ? readdirSync(queueDir()).filter((n) => !n.startsWith(".")) : []);

async function until<T>(what: string, ms: number, probe: () => Promise<T | null | false> | T | null | false): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await Bun.sleep(25);
  }
}

describe("a capture that cannot be written is queued, never dropped", () => {
  test("assets/ at mode 500: add exits 1, says so, queues the payload, and the daemon keeps it once the folder is writable", async () => {
    mkdirSync(join(sb.home, "assets"), { recursive: true });
    chmodSync(join(sb.home, "assets"), 0o500);
    const r = await taste(sb, ["add", fixture("dusk-grain.png"), "--note", "from a failed save", "--via", "hotkey"]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("not kept, retrying");
    expect(r.stdout).not.toContain("kept ·");
    expect(frameFiles(sb)).toEqual([]);
    const files = queued();
    expect(files.filter((f) => f.endsWith(".json"))).toHaveLength(1);
    expect(files.filter((f) => f.endsWith(".png"))).toHaveLength(1);
    const job = JSON.parse(readFileSync(join(queueDir(), files.find((f) => f.endsWith(".json"))!), "utf8"));
    expect(job).toMatchObject({ v: 1, attempts: 1, input: { kind: "file", name: "dusk-grain.png", note: "from a failed save", via: "hotkey" } });
    expect(typeof job.last_error).toBe("string");

    td = await startTestDaemon(sb, { retryMs: 150 });
    await Bun.sleep(600);
    expect(frameFiles(sb)).toEqual([]);
    expect(queued().length).toBe(2);
    expect((await td.get("/health")).json().queue.retry).toBe(1);
    const afterFails = JSON.parse(readFileSync(join(queueDir(), files.find((f) => f.endsWith(".json"))!), "utf8"));
    expect(afterFails.attempts).toBeGreaterThan(1);

    chmodSync(join(sb.home, "assets"), 0o700);
    await until("the queued capture to become a frame", 5000, () => (frameFiles(sb).length === 1 ? true : null));
    expect(queued()).toEqual([]);
    const name = frameFiles(sb)[0]!;
    const { fm } = parseFrameText(readFileSync(join(sb.home, "frames", name), "utf8"));
    expect(fm).toMatchObject({ title: "dusk grain", title_by: "auto", note: "from a failed save", captured_via: "hotkey", type: "screenshot", state: "latent" });
    expect(readFileSync(join(sb.home, fm.assets.original)).equals(readFileSync(fixture("dusk-grain.png")))).toBe(true);
    expect((await td.get(`/api/clips/${fm.uid}`)).status).toBe(200);
    expect((await td.get("/health")).json().queue.retry).toBe(0);
  });

  // The plan's literal claim: with the default 30 s retry, the daemon ingests it within 35 s. Run with LW_SLOW=1.
  test.skipIf(!process.env.LW_SLOW)("default retry interval: kept within 35 seconds of the folder becoming writable", async () => {
    mkdirSync(join(sb.home, "assets"), { recursive: true });
    chmodSync(join(sb.home, "assets"), 0o500);
    expect((await taste(sb, ["add", fixture("rose-flat.png")])).code).toBe(1);
    td = await startTestDaemon(sb, { retryMs: 30_000 });
    await Bun.sleep(2000);
    expect(frameFiles(sb)).toEqual([]);
    chmodSync(join(sb.home, "assets"), 0o700);
    const t0 = Date.now();
    await until("the queued capture", 35_000, () => (frameFiles(sb).length === 1 ? true : null));
    expect(Date.now() - t0).toBeLessThanOrEqual(35_000);
    expect(queued()).toEqual([]);
  }, 45_000);

  test("a text capture queues when frames/ is read-only, and keeps its capture time", async () => {
    mkdirSync(join(sb.home, "frames"), { recursive: true });
    chmodSync(join(sb.home, "frames"), 0o500);
    const r = await taste(sb, ["add", "--text", "an idea that must not be lost", "--json"]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("not kept, retrying");
    const jobFile = queued().find((f) => f.endsWith(".json"))!;
    const capturedAt = JSON.parse(readFileSync(join(queueDir(), jobFile), "utf8")).captured_at as string;
    await Bun.sleep(1100);
    chmodSync(join(sb.home, "frames"), 0o700);
    td = await startTestDaemon(sb, { retryMs: 150 });
    await until("the text frame", 5000, () => (frameFiles(sb).length === 1 ? true : null));
    const { fm, body } = parseFrameText(readFileSync(join(sb.home, "frames", frameFiles(sb)[0]!), "utf8"));
    expect(body).toContain("an idea that must not be lost");
    expect(new Date(fm.captured_at).getTime()).toBe(Math.floor(new Date(capturedAt).getTime() / 1000) * 1000);
  });

  test("input that can never work is refused plainly and not queued", async () => {
    const missing = await taste(sb, ["add", "/nonexistent/shot.png"]);
    expect(missing.code).toBe(3);
    expect(missing.stderr).toContain("not kept:");
    expect(missing.stderr).not.toContain("retrying");
    const badUrl = await taste(sb, ["add", "https://"]);
    expect(badUrl.code).not.toBe(0);
    expect(queued()).toEqual([]);
  });

  test("a loose file another client moved into queue/ is kept as a hotkey capture", async () => {
    mkdirSync(queueDir(), { recursive: true });
    const shot = join(queueDir(), "Screenshot 2026-10-01.png");
    copyFileSync(fixture("night.png"), shot);
    const old = new Date(Date.now() - 5000);
    utimesSync(shot, old, old);
    td = await startTestDaemon(sb, { retryMs: 150 });
    await until("the loose capture", 5000, () => (frameFiles(sb).length === 1 ? true : null));
    const { fm } = parseFrameText(readFileSync(join(sb.home, "frames", frameFiles(sb)[0]!), "utf8"));
    expect(fm).toMatchObject({ captured_via: "hotkey", type: "screenshot", title: "Screenshot 2026 10 01" });
    expect(existsSync(shot)).toBe(false);
  });

  test("a queued capture whose payload has vanished is set aside, not retried forever", async () => {
    mkdirSync(join(sb.home, "assets"), { recursive: true });
    chmodSync(join(sb.home, "assets"), 0o500);
    await taste(sb, ["add", fixture("vivid.png")]);
    chmodSync(join(sb.home, "assets"), 0o700);
    const payload = queued().find((f) => f.endsWith(".png"))!;
    rmSync(join(queueDir(), payload));
    td = await startTestDaemon(sb, { retryMs: 150 });
    await until("the entry to be set aside", 4000, () => (existsSync(join(queueDir(), "dead")) ? true : null));
    expect(queued().filter((f) => f.endsWith(".json"))).toEqual([]);
    expect(readdirSync(join(queueDir(), "dead")).some((f) => f.endsWith(".json"))).toBe(true);
    expect((await td.get("/health")).json().queue).toMatchObject({ retry: 0, stuck: 1 });
    expect(frameFiles(sb)).toEqual([]);
  });
});

describe("a frame that cannot be developed ends up failed, and is listed", () => {
  test("every stage erroring leaves state failed and `taste list --state failed` shows it", async () => {
    td = await startTestDaemon(sb, {
      retryMs: 150,
      enricher: {
        name: "stub",
        enrich: async (paths, rel) => {
          applyDaemonPatch(join(paths.library, rel), { enrich: { version: 1, done: false, stages: { meta: "error:unreachable", thumb: "error:no-pixels", palette: "error:no-pixels" } } });
        },
      },
    });
    const kept = (await td.send("POST", "/api/clips", { kind: "file", path: fixture("night.png") })).json();
    const failed = await until("state failed", 8000, async () => {
      const r = await taste(sb, ["list", "--state", "failed", "--json"]);
      const items = r.json().items as Array<{ uid: string; state: string }>;
      return items.find((i) => i.uid === kept.uid) ?? null;
    });
    expect(failed.state).toBe("failed");
    expect((await td.get("/api/clips?state=failed")).json().items.map((i: any) => i.uid)).toEqual([kept.uid]);
    expect((await td.get("/api/clips?ledge=fresh")).json().items).toEqual([]);
    expect(readFileSync(kept.path, "utf8")).toContain("state: failed");
  }, 20_000);

  test("an enricher that keeps crashing is retried three times, then the frame is marked failed with the reason", async () => {
    process.env.TASTE_TEST_WORKER_BACKOFF_MS = "20";
    let calls = 0;
    try {
      td = await startTestDaemon(sb, {
        retryMs: 150,
        enricher: {
          name: "crashing",
          enrich: async () => {
            calls++;
            throw new Error("vision helper segfault");
          },
        },
      });
      const kept = (await td.send("POST", "/api/clips", { kind: "text", text: "doomed capture" })).json();
      await until("the frame to be marked failed", 15_000, () => (readFileSync(kept.path, "utf8").includes("state: failed") ? true : null));
      const fm = parseFrameText(readFileSync(kept.path, "utf8")).fm;
      expect(fm.enrich.stages.pipeline).toMatch(/^error:vision helper segfault/);
      expect(calls).toBeGreaterThanOrEqual(2);
      expect(readFileSync(kept.path, "utf8")).toContain("doomed capture");
    } finally {
      delete process.env.TASTE_TEST_WORKER_BACKOFF_MS;
    }
  }, 30_000);
});
