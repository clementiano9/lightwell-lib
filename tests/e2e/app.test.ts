// @dr DR-01, DR-07, DR-08, DR-09, DR-24
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, raw, startDaemonProcess } from "../daemon-helpers.ts";
import { fixture, frameFiles, ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";
import { parseFrameText } from "../../src/core/frame.ts";

const TASTE_DIST = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
const SWIFT_DIR = join(ROOT, "swift", "app");
const SETUP_DIR = join(SWIFT_DIR, "Setup");
const SETUP_FIXTURES = join(ROOT, "tests", "fixtures", "setup");
const BUILD_DIR = mkdtempSync(join(tmpdir(), "lw-app-build-"));
const APP_BIN = process.env.LW_APP_BIN || join(BUILD_DIR, "lw");

beforeAll(() => {
  if (!existsSync(TASTE_DIST)) {
    const p = Bun.spawnSync([join(ROOT, "scripts", "build.sh")], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
    if (p.exitCode !== 0) throw new Error(`scripts/build.sh failed: ${p.stderr.toString()}`);
  }
  if (process.env.LW_APP_BIN) return;
  const swiftIn = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".swift")).map((f) => join(dir, f));
  const sources = [...swiftIn(SWIFT_DIR), ...swiftIn(SETUP_DIR)];
  const p = Bun.spawnSync(["swiftc", "-O", "-swift-version", "5", "-framework", "AppKit", "-framework", "Carbon", "-framework", "ServiceManagement", ...sources, "-o", APP_BIN], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (p.exitCode !== 0) throw new Error(`swiftc failed: ${p.stderr.toString()}`);
}, 300_000);

afterAll(() => rmSync(BUILD_DIR, { recursive: true, force: true }));

let sb: Sandbox;
const procs: ReturnType<typeof Bun.spawn>[] = [];

beforeEach(async () => {
  sb = sandbox();
  sb.env.TASTE_PORT = String(await freePort());
  sb.env.TASTE_NO_ENRICH = "1";
});

afterEach(() => {
  for (const p of procs.splice(0)) {
    try {
      p.kill("SIGKILL");
    } catch {
      /* gone */
    }
  }
  const pid = daemonPid();
  if (pid && alive(pid)) process.kill(pid, "SIGKILL");
  for (const d of ["assets", "frames"]) {
    try {
      chmodSync(join(sb.home, d), 0o700);
    } catch {
      /* not created */
    }
  }
  sb.cleanup();
});

const frame = (file: string) => parseFrameText(readFileSync(join(sb.home, "frames", file), "utf8")).fm;
const events = () =>
  readFileSync(join(sb.state, "events.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function daemonPid(): number | null {
  try {
    return JSON.parse(readFileSync(join(sb.state, "daemon.json"), "utf8")).pid;
  } catch {
    return null;
  }
}

async function until<T>(fn: () => T | Promise<T>, ms: number, step = 50): Promise<T | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await Bun.sleep(step);
  }
  return null;
}

async function app(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn([APP_BIN, ...args], { cwd: ROOT, env: { ...sb.env, TASTE_BIN: TASTE_DIST, ...env }, stdout: "pipe", stderr: "pipe" });
  try {
    const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    return { code, stdout, stderr, json: <T = any>() => JSON.parse(stdout.trim().split("\n").pop() ?? "{}") as T };
  } finally {
    proc.kill("SIGKILL");
  }
}

// Runs `fn` with a long-running copy of the app and always kills it afterwards, so a failed assertion cannot leak a process.
async function withApp<T>(env: Record<string, string>, fn: (a: ReturnType<typeof launch>) => Promise<T>, args: string[] = ["--headless-supervisor"]): Promise<T> {
  const a = launch(env, args);
  try {
    return await fn(a);
  } finally {
    a.proc.kill("SIGKILL");
    await a.proc.exited;
  }
}

// A long-running copy of the app. `log.text` collects its stderr. afterEach also kills it.
function launch(env: Record<string, string> = {}, args: string[] = ["--headless-supervisor"]) {
  const proc = Bun.spawn([APP_BIN, ...args], { cwd: ROOT, env: { ...sb.env, ...env }, stdout: "pipe", stderr: "pipe" });
  procs.push(proc);
  const log = { text: "" };
  void (async () => {
    for await (const chunk of proc.stderr as ReadableStream<Uint8Array>) log.text += new TextDecoder().decode(chunk);
  })();
  return { proc, log, spawns: () => (log.text.match(/daemon pid \d+/g) ?? []).length };
}

const ready = (a: ReturnType<typeof launch>) => until(() => a.log.text.includes("headless supervisor ready"), 8000);

// `taste` for the supervisor: the real CLI, so the real `daemon run --supervised` runs in the sandbox.
function realTaste(): string {
  const dir = join(sb.root, "bin");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "taste");
  writeFileSync(file, `#!/bin/sh\nexec "${process.execPath}" "${join(ROOT, "src", "cli", "main.ts")}" "$@"\n`);
  chmodSync(file, 0o755);
  return file;
}

function script(name: string, body: string): string {
  const dir = join(sb.root, "bin");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

const healthOf = async (port: number) => {
  try {
    const r = await raw(port, { path: "/health" });
    return r.status === 200 ? r.json<any>() : null;
  } catch {
    return null;
  }
};

const noHotkeyClash = () => ["lightwell-agent", "Lightwell"].every((name) => Bun.spawnSync(["pgrep", "-x", name], { stdout: "ignore", stderr: "ignore" }).exitCode !== 0);
const chordConfig = (region: string) => writeFileSync(join(sb.state, "config.json"), JSON.stringify({ hotkeys: { region, clipboard: null } }));

describe("hotkey registration", () => {
  test("--self-test registers the configured chord with status 0 and exits", async () => {
    chordConfig("ctrl+shift+cmd+j");
    const r = await app(["--self-test"]);
    expect(r.stdout.trim()).toBe("hotkey ctrl+shift+cmd+j registered status=0");
    expect(r.code).toBe(0);
  });

  test("an Option-letter chord falls back to ctrl+cmd+k (skipped while another copy owns that chord)", async () => {
    chordConfig("ctrl+shift+cmd+l");
    expect((await app(["--self-test"])).stdout.trim()).toBe("hotkey ctrl+shift+cmd+l registered status=0");
    if (!noHotkeyClash()) return;
    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ hotkeys: { region: "opt+k" } }));
    expect((await app(["--self-test"])).stdout.trim()).toBe("hotkey ctrl+cmd+k registered status=0");
  });
});

describe("run mode (headless, no status item, no hotkeys)", () => {
  test("stays alive, registers no hotkey, and exits 0 on SIGTERM", async () => {
    await withApp({ TASTE_BIN: realTaste() }, async (a) => {
      expect(await ready(a)).toBeTruthy();
      await Bun.sleep(500);
      expect(a.log.text).not.toContain("hotkey");
      expect(a.proc.exitCode).toBeNull();
      a.proc.kill("SIGTERM");
      expect(await a.proc.exited).toBe(0);
    });
  });

  test("one copy per state folder: a second launch exits 0 and leaves the first running", async () => {
    await withApp({ TASTE_BIN: realTaste() }, async (first) => {
      expect(await ready(first)).toBeTruthy();
      const lock = join(sb.state, "app.lock");
      expect(readFileSync(lock, "utf8").trim()).toBe(String(first.proc.pid));
      const second = await app(["--headless-supervisor"], { TASTE_BIN: realTaste() });
      expect(second.code).toBe(0);
      expect(second.stderr).toContain("another copy is running");
      expect(first.proc.exitCode).toBeNull();
      expect(readFileSync(lock, "utf8").trim()).toBe(String(first.proc.pid));
    });
  });

  test("a lock held for a moment (the daemon's lockf probe) is retried, so the launch is not refused", async () => {
    const lock = join(sb.state, "app.lock");
    await app(["--guards"]); // a warm start, so the launch below reaches the lock well inside the holder's window
    const holder = Bun.spawn(["/usr/bin/lockf", "-k", lock, "/bin/sleep", "0.25"], { stdout: "ignore", stderr: "ignore" });
    procs.push(holder);
    const held = () => existsSync(lock) && Bun.spawnSync(["/usr/bin/lockf", "-k", "-t", "0", lock, "/usr/bin/true"], { stdout: "ignore", stderr: "ignore" }).exitCode === 75;
    expect(await until(held, 2000, 2)).toBeTruthy();
    await withApp({ TASTE_BIN: script("taste", "sleep 5") }, async (a) => {
      expect(await ready(a)).toBeTruthy();
      expect(a.log.text).not.toContain("another copy is running");
      expect(a.proc.exitCode).toBeNull();
      expect(readFileSync(lock, "utf8").trim().split(/\s+/)[0]).toBe(String(a.proc.pid));
    });
  });

  test("a copy started the old launchd way does not evict the running copy", async () => {
    await withApp({ TASTE_BIN: realTaste() }, async (first) => {
      expect(await ready(first)).toBeTruthy();
      const second = await app(["--headless-supervisor"], { LIGHTWELL_AGENT_LAUNCHD: "1" });
      expect(second.code).toBe(0);
      expect(first.proc.exitCode).toBeNull();
    });
  });
});

describe("supervisor", () => {
  test("starts the daemon on TASTE_PORT with --supervised and reports the app as its supervisor", async () => {
    await withApp({ TASTE_BIN: realTaste() }, async (a) => {
      const h = await until(() => healthOf(Number(sb.env.TASTE_PORT)), 15_000, 100);
      expect(h).toBeTruthy();
      expect(h.supervisor).toBe("app");
      expect(h.paused).toBe(false);
      expect(await until(() => a.log.text.includes("daemon running"), 4000)).toBeTruthy();
    });
  }, 30_000);

  test("restarts the daemon within 2 s after it is killed", async () => {
    await withApp({ TASTE_BIN: realTaste() }, async (a) => {
      const port = Number(sb.env.TASTE_PORT);
      expect(await until(() => healthOf(port), 15_000, 100)).toBeTruthy();
      const old = daemonPid()!;
      expect(a.spawns()).toBe(1);
      const t0 = Date.now();
      process.kill(old, "SIGKILL");
      expect(await until(() => a.spawns() === 2, 2000, 20)).toBeTruthy();
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(await until(async () => (daemonPid() !== old ? await healthOf(port) : null), 15_000, 100)).toBeTruthy();
    });
  }, 40_000);

  test("with the pause flag set it stops the daemon and does not restart it; removing the flag starts it again", async () => {
    await withApp({ TASTE_BIN: realTaste() }, async (a) => {
      const port = Number(sb.env.TASTE_PORT);
      expect(await until(() => healthOf(port), 15_000, 100)).toBeTruthy();
      const pid = daemonPid()!;

      writeFileSync(join(sb.state, "daemon.paused"), "");
      expect(await until(() => !alive(pid), 3500, 50)).toBeTruthy();
      await Bun.sleep(3500);
      expect(a.spawns()).toBe(1);
      expect(a.log.text).toContain("daemon paused");

      rmSync(join(sb.state, "daemon.paused"));
      expect(await until(async () => (a.spawns() === 2 ? await healthOf(port) : null), 15_000, 100)).toBeTruthy();
      expect(a.proc.exitCode).toBeNull();
    });
  }, 40_000);

  test("a pause flag that exists at launch keeps the daemon from starting", async () => {
    writeFileSync(join(sb.state, "daemon.paused"), "");
    await withApp({ TASTE_BIN: realTaste() }, async (a) => {
      expect(await until(() => a.log.text.includes("daemon paused"), 5000)).toBeTruthy();
      await Bun.sleep(2500);
      expect(a.spawns()).toBe(0);
      expect(existsSync(join(sb.state, "daemon.json"))).toBe(false);
    });
  }, 20_000);

  test("killing the app ends the daemon within 3 s", async () => {
    await withApp({ TASTE_BIN: realTaste() }, async (a) => {
      expect(await until(() => healthOf(Number(sb.env.TASTE_PORT)), 15_000, 100)).toBeTruthy();
      const pid = daemonPid()!;
      a.proc.kill("SIGKILL");
      await a.proc.exited;
      expect(await until(() => !alive(pid), 3500, 50)).toBeTruthy();
    });
  }, 30_000);

  test("passes its own pid to the daemon with --parent-pid and records it first in app.lock", async () => {
    const argsLog = join(sb.state, "stub-args.log");
    const stub = script("taste", `echo "$@" >> "${argsLog}"\nsleep 4`);
    await withApp({ TASTE_BIN: stub }, async (a) => {
      expect(await until(() => existsSync(argsLog), 5000)).toBeTruthy();
      expect(readFileSync(argsLog, "utf8").trim()).toBe(`daemon run --supervised --parent-pid ${a.proc.pid}`);
      expect(Number(readFileSync(join(sb.state, "app.lock"), "utf8").trim().split(/\s+/)[0])).toBe(a.proc.pid);
    });
  }, 20_000);

  test("killing the app right after it spawns the daemon leaves no daemon, so a relaunch does not get exit 7", async () => {
    const first = launch({ TASTE_BIN: realTaste() });
    try {
      expect(await until(() => /daemon pid \d+/.test(first.log.text), 10_000, 5)).toBeTruthy();
      const pid = Number(/daemon pid (\d+)/.exec(first.log.text)![1]);
      first.proc.kill("SIGKILL");
      await first.proc.exited;
      expect(await until(() => !alive(pid), 4000, 50)).toBeTruthy();
    } finally {
      first.proc.kill("SIGKILL");
    }
    rmSync(join(sb.state, "daemon.json"), { force: true });
    await withApp({ TASTE_BIN: realTaste() }, async (b) => {
      expect(await until(() => healthOf(Number(sb.env.TASTE_PORT)), 15_000, 100)).toBeTruthy();
      expect(b.log.text).not.toContain("status 7");
    });
  }, 40_000);

  test("SIGTERM on the app ends the daemon and exits 0", async () => {
    await withApp({ TASTE_BIN: realTaste() }, async (a) => {
      expect(await until(() => healthOf(Number(sb.env.TASTE_PORT)), 15_000, 100)).toBeTruthy();
      const pid = daemonPid()!;
      a.proc.kill("SIGTERM");
      expect(await a.proc.exited).toBe(0);
      expect(alive(pid)).toBe(false);
    });
  }, 30_000);

  test("exit 7 (another daemon holds the state folder) is shown, not retried in a loop", async () => {
    const other = await startDaemonProcess(sb);
    try {
      await withApp({ TASTE_BIN: realTaste() }, async (a) => {
        expect(await until(() => a.log.text.includes("daemon exited status 7"), 15_000, 100)).toBeTruthy();
        expect(a.log.text).toContain("daemon conflict");
        await Bun.sleep(3500);
        expect(a.spawns()).toBe(1);
        expect(a.proc.exitCode).toBeNull();
      });
    } finally {
      await other.stop();
    }
  }, 40_000);

  test("a daemon that keeps crashing at once is restarted with a growing delay", async () => {
    const starts = join(sb.state, "stub-starts.log");
    const stub = script("taste", `echo $$ >> "${starts}"\nexit 1`);
    await withApp({ TASTE_BIN: stub }, async (a) => {
      await Bun.sleep(4500);
      const n = readFileSync(starts, "utf8").trim().split("\n").length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(4);
      expect(a.proc.exitCode).toBeNull();
      expect(a.log.text).toContain("daemon backoff");
    });
  }, 20_000);

  test("a daemon that crashes after about 6 s does not reset the backoff: each restart waits longer", async () => {
    const starts = join(sb.state, "stub-starts.log");
    const stub = script("taste", `perl -MTime::HiRes=time -e 'printf "%d\\n", time*1000' >> "${starts}"\nsleep 6\nexit 1`);
    await withApp({ TASTE_BIN: stub }, async () => {
      const times = () => (existsSync(starts) ? readFileSync(starts, "utf8").trim().split("\n").filter(Boolean).map(Number) : []);
      expect(await until(() => times().length >= 3, 22_000, 200)).toBeTruthy();
      const [t1, t2, t3] = times() as [number, number, number];
      expect(t3 - t2).toBeGreaterThan(t2 - t1 + 700);
    });
  }, 40_000);

  test("without a taste binary it stays alive and says so", async () => {
    await withApp({ TASTE_BIN: "", HOME: sb.fakeHome }, async (a) => {
      expect(await until(() => a.log.text.includes("taste binary was not found"), 5000)).toBeTruthy();
      expect(a.log.text).toContain("daemon missingBinary");
      expect(a.proc.exitCode).toBeNull();
    });
  }, 20_000);
});

describe("finding taste", () => {
  const stubJson = '{"uid":"u1","id":"i1","duplicate":false,"mark":{"label":"kept \\u00b7 fresh"}}';

  test("the taste next to the executable wins over TASTE_BIN", async () => {
    const macos = join(sb.root, "Fake.app", "Contents", "MacOS");
    mkdirSync(macos, { recursive: true });
    copyFileSync(APP_BIN, join(macos, "Lightwell"));
    chmodSync(join(macos, "Lightwell"), 0o755);
    const log = join(sb.root, "sibling.log");
    writeFileSync(join(macos, "taste"), `#!/bin/sh\necho "$@" >> "${log}"\necho '${stubJson}'\n`);
    chmodSync(join(macos, "taste"), 0o755);
    const proc = Bun.spawn([join(macos, "Lightwell"), "--simulate", "capture-region", "--file", fixture("dusk-grain.png"), "--no-ui"], {
      cwd: ROOT,
      env: { ...sb.env, TASTE_BIN: TASTE_DIST },
      stdout: "pipe",
      stderr: "pipe",
    });
    procs.push(proc);
    expect(await proc.exited).toBe(0);
    expect(readFileSync(log, "utf8")).toContain("add --via hotkey --json --no-thumb");
    expect(frameFiles(sb).length).toBe(0);
  });

  test("with no sibling and no TASTE_BIN it falls back to ~/.local/bin/taste", async () => {
    const bin = join(sb.fakeHome, ".local", "bin");
    mkdirSync(bin, { recursive: true });
    const log = join(sb.root, "shim.log");
    writeFileSync(join(bin, "taste"), `#!/bin/sh\necho "$@" >> "${log}"\necho '${stubJson}'\n`);
    chmodSync(join(bin, "taste"), 0o755);
    const r = await app(["--simulate", "capture-region", "--file", fixture("dusk-grain.png"), "--no-ui"], { TASTE_BIN: "", HOME: sb.fakeHome, PATH: "/usr/bin:/bin" });
    expect(r.code).toBe(0);
    expect(readFileSync(log, "utf8")).toContain("add --via hotkey --json");
  });

  test("with nothing to run, the keep fails and the picture is queued", async () => {
    const r = await app(["--simulate", "capture-region", "--file", fixture("dusk-grain.png"), "--no-ui"], { TASTE_BIN: "", HOME: sb.fakeHome, PATH: "/usr/bin:/bin" });
    expect(r.json()).toMatchObject({ kept: false, mark: "not kept, retrying", queued: true });
  });
});

describe("region capture (simulated file)", () => {
  test("keeps the picture as a hotkey screenshot, says so, and the mark comes fast", async () => {
    const r = await app(["--simulate", "capture-region", "--file", fixture("dusk-grain.png"), "--no-ui"]);
    expect(r.code).toBe(0);
    const j = r.json();
    expect(j).toMatchObject({ kept: true, mark: "kept · fresh", via: "hotkey", queued: false });
    expect(j.mark_ms).toBeLessThan(2000);
    const files = frameFiles(sb);
    expect(files.length).toBe(1);
    expect(frame(files[0]!)).toMatchObject({ captured_via: "hotkey", type: "screenshot", state: "latent" });
    expect(existsSync(fixture("dusk-grain.png"))).toBe(true);
  });

  test("the same picture twice is 'already kept'", async () => {
    await app(["--simulate", "capture-region", "--file", fixture("rose-flat.png"), "--no-ui"]);
    const j = (await app(["--simulate", "capture-region", "--file", fixture("rose-flat.png"), "--no-ui"])).json();
    expect(j).toMatchObject({ kept: true, mark: "already kept", duplicate: true });
    expect(frameFiles(sb).length).toBe(1);
  });

  test("capture and mark events reach events.jsonl for taste stats", async () => {
    await app(["--simulate", "capture-region", "--file", fixture("cool-clean.png"), "--no-ui"]);
    const ev = events();
    expect(ev.find((e) => e.e === "capture")).toMatchObject({ via: "hotkey", duplicate: false });
    expect(typeof ev.find((e) => e.e === "mark")?.ms).toBe("number");
    const stats = (await taste(sb, ["stats", "--json"])).json<any>();
    expect(JSON.stringify(stats)).toContain("mark latency");
  });

  test("a failed add shows 'not kept, retrying', copies the picture to queue/ and leaves the source alone", async () => {
    const src = join(sb.root, "cap.png");
    copyFileSync(fixture("night.png"), src);
    const r = await app(["--simulate", "capture-region", "--file", src, "--no-ui"], { TASTE_TEST_FAIL_ADD: "1" });
    expect(r.code).toBe(1);
    expect(r.json()).toMatchObject({ kept: false, mark: "not kept, retrying", queued: true });
    expect(readdirSync(join(sb.state, "queue")).length).toBe(1);
    expect(existsSync(src)).toBe(true);
    expect(frameFiles(sb).length).toBe(0);
  });

  test("when taste itself queued the capture (read-only library), the app does not queue it a second time", async () => {
    await taste(sb, ["add", "--text", "seed"]);
    chmodSync(join(sb.home, "assets"), 0o500);
    chmodSync(join(sb.home, "frames"), 0o500);
    const r = await app(["--simulate", "capture-region", "--file", fixture("vivid.png"), "--no-ui"]);
    expect(r.json()).toMatchObject({ kept: false, mark: "not kept, retrying", queued: true });
    const queue = readdirSync(join(sb.state, "queue"));
    expect(queue.filter((n) => n.endsWith(".json")).length).toBe(1);
    expect(queue.filter((n) => n.startsWith("hotkey-")).length).toBe(0);
  });

  test("a missing --file is a usage error", async () => {
    expect((await app(["--simulate", "capture-region", "--no-ui"])).code).toBe(2);
    expect((await app(["--simulate", "frobnicate", "--no-ui"])).code).toBe(2);
  });
});

describe("the tile comes before the keep (DR-08)", () => {
  const picture = () => fixture("dusk-grain.png");
  const ofKind = (kind: string) => events().filter((e) => e.e === kind);

  test("a slow add does not delay the tile; 'kept' is recorded only after it returns", async () => {
    const stub = script("taste", `sleep 1\necho '{"uid":"u1","id":"i1","duplicate":false,"mark":{"label":"kept"}}'`);
    const j = (await app(["--simulate", "capture-region", "--file", picture(), "--no-ui"], { TASTE_BIN: stub })).json();
    expect(j.mark_ms).toBeLessThan(300);
    expect(j.kept_ms).toBeGreaterThanOrEqual(1000);
    expect(events().map((e) => e.e)).toEqual(["mark", "capture", "kept"]);
    expect(ofKind("mark")[0]).toMatchObject({ via: "hotkey", ms: j.mark_ms, picture: true });
  });

  test("a failed keep has a tile and no 'kept'", async () => {
    const j = (await app(["--simulate", "capture-region", "--file", picture(), "--no-ui"], { TASTE_TEST_FAIL_ADD: "1" })).json();
    expect(j).toMatchObject({ kept: false, kept_ms: null, mark: "not kept, retrying" });
    expect(ofKind("mark").length).toBe(1);
    expect(ofKind("kept").length).toBe(0);
  });

  const five = () =>
    ["dusk-grain.png", "rose-flat.png", "cool-clean.png", "night.png", "vivid.png"].flatMap((n) => ["--file", fixture(n)]);

  test("several files are one `taste add`, one tile and one note", async () => {
    const log = join(sb.state, "stub-args.log");
    const stub = script("taste", `echo "$@" >> "${log}"\nexec "${TASTE_DIST}" "$@"`);
    const j = (await app(["--simulate", "capture-files", ...five(), "--no-ui"], { TASTE_BIN: stub })).json();
    expect(j).toMatchObject({ kept: true, mark: "kept · fresh", note: "5 files", via: "drop" });
    expect(readFileSync(log, "utf8").trim().split("\n").length).toBe(1);
    expect(frameFiles(sb).length).toBe(5);
    expect(ofKind("mark").length).toBe(1);
    expect(ofKind("kept")[0]).toMatchObject({ via: "drop", count: 5 });
  });

  test("one missing file among several is a failure that names how many, and the rest are kept", async () => {
    const r = await app(["--simulate", "capture-files", "--file", picture(), "--file", join(sb.root, "gone.png"), "--no-ui"]);
    expect(r.code).toBe(1);
    expect(r.json()).toMatchObject({ kept: false, note: "1 of 2 not kept" });
    expect(frameFiles(sb).length).toBe(1);
    expect(ofKind("kept").length).toBe(0);
  });

  test("when every add fails, every file is queued", async () => {
    await app(["--simulate", "capture-files", ...five(), "--no-ui"], { TASTE_TEST_FAIL_ADD: "1" });
    expect(readdirSync(join(sb.state, "queue")).length).toBe(5);
  });
});

describe("the source moment (DR-24)", () => {
  const sourceOf = async (args: string[]) => {
    await app([...args, "--no-ui"]);
    return frame(frameFiles(sb)[0]!).source;
  };
  const inFolder = (...parts: string[]) => {
    const dir = join(sb.root, ...parts);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "shot.png");
    copyFileSync(fixture("night.png"), file);
    return file;
  };

  test("the hotkey records the front app", async () => {
    const s = await sourceOf(["--simulate", "capture-region", "--file", fixture("night.png"), "--front-app", "Figma"]);
    expect(s).toMatchObject({ app: "Figma", context: "from Figma" });
  });

  test("a drop from Finder records the containing folder and no app", async () => {
    // The sandbox sits under a temporary folder, which is never named, so this one is inside the repository's ignored dist/.
    const dir = mkdtempSync(join(ROOT, "dist", "lw-folder-"));
    try {
      const file = join(dir, "shot.png");
      copyFileSync(fixture("night.png"), file);
      const s = await sourceOf(["--simulate", "capture-files", "--file", file, "--front-app", "Finder"]);
      expect(s).toMatchObject({ app: null, context: `from ${dir.split("/").pop()}` });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a temporary folder or the home folder is not named", async () => {
    const s = await sourceOf(["--simulate", "capture-files", "--file", inFolder("drop"), "--front-app", "Finder"]);
    expect(s).toMatchObject({ app: null, context: null });
  });

  test("no front app, no source", async () => {
    expect(await sourceOf(["--simulate", "capture-region", "--file", fixture("night.png")])).toMatchObject({ app: null, context: null });
  });

  test("the app reads no window title", () => {
    for (const f of readdirSync(SWIFT_DIR).filter((n) => n.endsWith(".swift"))) expect(readFileSync(join(SWIFT_DIR, f), "utf8")).not.toMatch(/kCGWindowName|CGWindowListCopyWindowInfo/);
  });

  test("'add a line' opens the image with the note asked for", () => {
    expect(readFileSync(join(SWIFT_DIR, "Actions.swift"), "utf8")).toContain('openLightwell(route: "#/loupe/\\(uid)?note=1")');
  });
});

describe("the toast when the daemon is down or paused", () => {
  const DOWN = "kept. It develops when Lightwell runs.";

  test("a kept picture says it develops when Lightwell runs", async () => {
    for (const state of ["down", "paused"]) {
      const r = await app(["--simulate", "capture-region", "--file", fixture(state === "down" ? "bright-muted.png" : "night.png"), "--no-ui", "--daemon-state", state]);
      expect(r.json()).toMatchObject({ kept: true, mark: DOWN });
    }
  });

  test("a running daemon, a duplicate, and a failure keep their own labels", async () => {
    const up = await app(["--simulate", "capture-region", "--file", fixture("vivid.png"), "--no-ui", "--daemon-state", "running"]);
    expect(up.json().mark).toBe("kept · fresh");
    const dup = await app(["--simulate", "capture-region", "--file", fixture("vivid.png"), "--no-ui", "--daemon-state", "down"]);
    expect(dup.json()).toMatchObject({ duplicate: true, mark: "already kept" });
    const bad = await app(["--simulate", "capture-region", "--file", fixture("cool-clean.png"), "--no-ui", "--daemon-state", "down"], { TASTE_TEST_FAIL_ADD: "1" });
    expect(bad.json().mark).toBe("not kept, retrying");
  });
});

describe("clipboard capture (opt-in)", () => {
  test("text becomes a text frame and a link becomes a page frame, both via hotkey", async () => {
    const a = await app(["--simulate", "capture-clipboard", "--text", "warm dusk idea for the menu", "--no-ui"]);
    expect(a.json()).toMatchObject({ kept: true, mark: "kept · fresh" });
    const b = await app(["--simulate", "capture-clipboard", "--text", "https://example.com/dusk", "--no-ui"]);
    expect(b.json().kept).toBe(true);
    const fms = frameFiles(sb).map(frame);
    expect(fms.map((f) => f.type).sort()).toEqual(["page", "text"]);
    expect(fms.every((f) => f.captured_via === "hotkey")).toBe(true);
  });

  test("a failed text capture is queued as a job the daemon understands", async () => {
    const r = await app(["--simulate", "capture-clipboard", "--text", "kept while the disk says no", "--no-ui"], { TASTE_TEST_FAIL_ADD: "1" });
    expect(r.json()).toMatchObject({ kept: false, queued: true });
    const job = readdirSync(join(sb.state, "queue")).find((n) => n.endsWith(".json"))!;
    expect(JSON.parse(readFileSync(join(sb.state, "queue", job), "utf8")).input).toMatchObject({ kind: "text", text: "kept while the disk says no", via: "hotkey" });
  });
});

describe("SC7 guards", () => {
  test("a sandbox run skips the login item and the Screen Recording request", async () => {
    expect((await app(["--guards"])).json<any>()).toEqual({ sandbox: true, login_item: "skipped", screen_access_request: "skipped" });
    const r = await app(["--unregister-login-item"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("login item skipped");
  });

  test("outside a sandbox the guards would allow them (nothing is called)", async () => {
    const env = { ...sb.env, TASTE_HOME: "", TASTE_STATE: "" };
    const proc = Bun.spawn([APP_BIN, "--guards"], { cwd: ROOT, env, stdout: "pipe", stderr: "pipe" });
    procs.push(proc);
    const out = JSON.parse((await new Response(proc.stdout).text()).trim());
    expect(out).toEqual({ sandbox: false, login_item: "allowed", screen_access_request: "allowed" });
  });
});

describe("menu and bundle contract", () => {
  const menu = async (state: string) => (await app(["--menu-items", state])).json<any>();

  test("the menu has Open Lightwell, Pause or Resume, Setup, Uninstall Lightwell and Quit", async () => {
    expect((await menu("running")).items).toEqual(["Open Lightwell", "Pause", "Setup", "Uninstall Lightwell", "Quit"]);
    expect((await menu("paused")).items).toEqual(["Open Lightwell", "Resume", "Setup", "Uninstall Lightwell", "Quit"]);
  });

  test("the icon state and status line follow the supervisor state", async () => {
    expect(await menu("running")).toMatchObject({ icon: "running", status: "Running" });
    expect(await menu("paused")).toMatchObject({ icon: "paused", status: "Paused" });
    expect(await menu("conflict")).toMatchObject({ icon: "attention", status: "Another Lightwell is running" });
    expect(await menu("missingBinary")).toMatchObject({ icon: "attention", status: "Needs attention" });
  });

  test("Info.plist carries the M2 contract keys", () => {
    const file = join(SWIFT_DIR, "Info.plist");
    expect(Bun.spawnSync(["plutil", "-lint", file], { stdout: "pipe" }).stdout.toString()).toContain("OK");
    const plist = JSON.parse(Bun.spawnSync(["plutil", "-convert", "json", "-o", "-", file], { stdout: "pipe" }).stdout.toString());
    expect(plist.CFBundleIdentifier).toBe("com.lightwell.app");
    expect(plist.CFBundleExecutable).toBe("Lightwell");
    expect(plist.LSUIElement).toBe(true);
    expect(plist.CFBundleURLTypes[0].CFBundleURLSchemes).toContain("lightwell");
    const svc = plist.NSServices[0];
    expect(svc.NSMenuItem.default).toBe("Keep in Lightwell");
    expect(svc.NSMessage).toBe("keepInLightwell");
    expect(svc.NSSendFileTypes.length).toBeGreaterThan(0);
    expect(svc.NSSendTypes.length).toBeGreaterThan(0);
    expect(typeof plist.NSSpeechRecognitionUsageDescription).toBe("string");
  });

  test("no source or plist file has an em or en dash in its copy", () => {
    const dash = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);
    for (const dir of [SWIFT_DIR, SETUP_DIR]) for (const f of readdirSync(dir).filter((n) => /\.(swift|plist)$/.test(n))) expect(readFileSync(join(dir, f), "utf8")).not.toMatch(dash);
  });
});

describe("what the app links", () => {
  const nm = () => Bun.spawnSync(["nm", "-u", APP_BIN], { stdout: "pipe" }).stdout.toString();

  test("no Accessibility, event-tap, ScreenCaptureKit, window-list or AppleScript symbol", () => {
    expect(nm()).not.toMatch(/AXIsProcessTrusted|AXUIElement|CGEventTapCreate|SCShareableContent|CGWindowListCreateImage|NSAppleScript/);
  });

  test("it asks for Screen Recording through the preflight and request calls, and registers the login item through SMAppService", () => {
    expect(nm()).toMatch(/CGPreflightScreenCaptureAccess/);
    expect(nm()).toMatch(/CGRequestScreenCaptureAccess/);
    expect(nm()).toMatch(/SMAppService/);
  });
});

describe("setup checklist (no window, no TCC)", () => {
  const WP3A_ROWS = ["screen_recording", "background_item", "phone_inbox", "chrome_host", "chrome_seen", "speech", "shim", "claude", "codex", "gemini", "cursor"];
  const fx = (name: string) => join(SETUP_FIXTURES, `${name}.json`);
  const EXT = "/Users/test/lightwell/extension";
  const dump = async (name: string, extra: string[] = [], env: Record<string, string> = {}) => {
    const r = await app(["--setup-dump", "--setup-fixture", fx(name), ...extra], { TASTE_EXTENSION_DIR: EXT, ...env });
    expect(r.code).toBe(0);
    return r.json<any>();
  };
  const rowOf = (d: any, id: string) => d.rows.find((r: any) => r.id === id);
  const titles = (d: any, id: string): string[] => rowOf(d, id).buttons.map((b: any) => b.title);
  const noTcc = (d: any) => {
    expect(d.platform_calls.tcc).toBe(0);
    expect(d.platform_calls.service_management).toBe(0);
  };

  test("a fresh fixture shows each row with its state word and its button", async () => {
    const d = await dump("fresh");
    expect(d.source).toBe("fixture");
    const seen = Object.fromEntries(d.rows.map((r: any) => [r.id, [r.state_word, ...r.buttons.map((b: any) => b.title)]]));
    expect(seen).toEqual({
      screen_recording: ["To do", "Request"],
      background_item: ["To do", "Open Login Items settings"],
      phone_inbox: ["To do", "Get the Shortcut", "Save", "Remove link"],
      chrome_host: ["To do", "Install"],
      chrome_seen: ["Not available", "Reveal extension folder", "Copy chrome://extensions"],
      speech: ["To do", "Download now"],
      shim: ["Done"],
      claude: ["To do", "Review and connect"],
      codex: ["To do"],
      gemini: ["Not available"],
      cursor: ["Not available"],
    });
    expect(rowOf(d, "screen_recording").detail.startsWith("Lightwell only saves the region you drag.")).toBe(true);
    expect(d.summary).toBe("1 of 8 done");
  });

  test("Screen Recording and the login item follow the app's own answers", async () => {
    const mixed = await dump("mixed");
    expect(rowOf(mixed, "screen_recording")).toMatchObject({ state: "warn", state_word: "Needs attention" });
    expect(titles(mixed, "screen_recording")).toEqual(["Open Settings"]);
    expect(rowOf(mixed, "background_item")).toMatchObject({ state: "warn" });
    expect(titles(mixed, "background_item")).toEqual(["Open Login Items settings"]);
    const ready = await dump("ready");
    expect(rowOf(ready, "screen_recording")).toMatchObject({ state: "ok", state_word: "Done" });
    expect(rowOf(ready, "background_item")).toMatchObject({ state: "ok", state_word: "Done" });
    expect(titles(ready, "screen_recording")).toEqual([]);
    expect(ready.summary).toBe("11 of 11 done");
  });

  test("Chrome: reveal and copy buttons are off until the host is installed, then on, and gone when done", async () => {
    const fresh = await dump("fresh");
    expect(rowOf(fresh, "chrome_seen").buttons.map((b: any) => b.enabled)).toEqual([false, false]);
    const mixed = await dump("mixed");
    expect(rowOf(mixed, "chrome_seen").buttons.map((b: any) => b.enabled)).toEqual([true, true]);
    expect(rowOf(mixed, "chrome_seen").notes.join(" ")).toContain("Developer mode");
    expect(titles(await dump("ready"), "chrome_seen")).toEqual([]);
  });

  test("AI tools: Review and connect, Repair when partial, and the Codex hooks note when hooks are not supported", async () => {
    const fresh = await dump("fresh");
    expect(rowOf(fresh, "codex").notes).toEqual(["Update Codex, then trust the hooks in /hooks."]);
    expect(titles(fresh, "codex")).toEqual([]);
    expect(titles(await dump("mixed"), "claude")).toEqual(["Review and repair"]);
    expect(titles(fresh, "gemini")).toEqual([]);
  });

  test("row ids are the WP-3a keys, in order, for the fixtures and for the real CLI", async () => {
    for (const name of ["fresh", "mixed", "ready"]) expect((await dump(name)).rows.map((r: any) => r.id)).toEqual(WP3A_ROWS);
    const cli = await taste(sb, ["setup", "status", "--json"]);
    expect(cli.code).toBe(0);
    const cliRows = cli.json<any>().rows;
    expect(cliRows.map((r: any) => r.id)).toEqual(WP3A_ROWS);
    const live = await app(["--setup-dump"], { TASTE_BIN: realTaste() });
    expect(live.code).toBe(0);
    const d = live.json<any>();
    expect(d.rows.map((r: any) => r.id)).toEqual(WP3A_ROWS);
    expect(d.rows.map((r: any) => r.state_word)).toEqual(d.rows.map((r: any, i: number) => ({ ok: "Done", todo: "To do", warn: "Needs attention", unavailable: "Not available", unknown_from_cli: "Not checked" })[cliRows[i].state as string]));
    expect(d.source).toBe("taste (guarded)");
    noTcc(d);
  });

  test("a CLI answer with no app block leaves Screen Recording and the login item unchecked", async () => {
    const d = await dump("sandbox");
    for (const id of ["screen_recording", "background_item"]) {
      expect(rowOf(d, id)).toMatchObject({ state: "unknown_from_cli", state_word: "Not checked" });
      expect(titles(d, id)).toEqual([]);
    }
    noTcc(d);
  });

  describe("phone row QR", () => {
    const SHORTCUT = "https://www.icloud.com/shortcuts/abc123";

    test("the fixture link renders a non-empty QR that CIDetector decodes back to the link", async () => {
      const png = join(sb.root, "qr.png");
      const d = await dump("fresh", ["--setup-qr-out", png]);
      const qr = rowOf(d, "phone_inbox").qr;
      expect(qr.url).toBe(SHORTCUT);
      expect(qr.width).toBeGreaterThan(100);
      expect(qr.height).toBe(qr.width);
      expect(qr.decoded).toBe(SHORTCUT);
      const bytes = readFileSync(png);
      expect(bytes.length).toBeGreaterThan(200);
      expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    });

    test("a long link with a query string still decodes", async () => {
      const url = `https://www.icloud.com/shortcuts/${"a1b2c3d4".repeat(6)}?from=lightwell&n=42`;
      const f = join(sb.root, "long.json");
      const base = JSON.parse(readFileSync(fx("fresh"), "utf8"));
      base.rows.find((r: any) => r.id === "phone_inbox").shortcut_url = url;
      writeFileSync(f, JSON.stringify(base));
      const d = (await app(["--setup-dump", "--setup-fixture", f])).json<any>();
      expect(rowOf(d, "phone_inbox").qr).toMatchObject({ url, decoded: url });
    });

    test("without a link there is no QR and the row says where to add it", async () => {
      const d = await dump("mixed");
      const row = rowOf(d, "phone_inbox");
      expect(row.qr).toBeUndefined();
      expect(row.notes).toContain("Paste your Shortcut's iCloud link here");
      expect(row.field).toEqual({ id: "phone_inbox.shortcut_url", placeholder: "Paste your Shortcut's iCloud link here", value: "" });
      expect(row.buttons.map((b: any) => b.title)).toEqual(["Save"]);
    });

    test("a done phone row drops the QR and shows the folders", async () => {
      const row = rowOf(await dump("ready"), "phone_inbox");
      expect(row).toMatchObject({ state: "ok", state_word: "Done" });
      expect(row.qr).toBeUndefined();
      expect(row.notes.join("\n")).toContain("Lightwell Inbox: ready");
    });
  });

  describe("SC7: no TCC, no login item, no real install", () => {
    test("pressing every button in a fixture run records the action and calls nothing", async () => {
      const fresh = await dump("fresh");
      const ids: string[] = fresh.rows.flatMap((r: any) => r.buttons.filter((b: any) => b.enabled).map((b: any) => b.id));
      expect(ids).toEqual(["screen_recording.request", "background_item.open_settings", "phone_inbox.open", "phone_inbox.save_link", "phone_inbox.clear_link", "chrome_host.cli", "speech.cli", "claude.connect"]);
      for (const id of ids) {
        const d = await dump("fresh", ["--setup-press", id]);
        expect(d.pressed).toMatchObject({ id, found: true });
        noTcc(d);
        expect(d.platform_calls.skipped.length).toBeLessThanOrEqual(1);
      }
      expect((await dump("fresh", ["--setup-press", "screen_recording.request"])).platform_calls.skipped).toEqual(["request screen recording"]);
      expect((await dump("fresh", ["--setup-press", "background_item.open_settings"])).platform_calls.skipped).toEqual(["open login items settings"]);
      expect((await dump("fresh", ["--setup-press", "chrome_host.cli"])).platform_calls.skipped).toEqual(["run taste install chrome"]);
      expect((await dump("fresh", ["--setup-press", "speech.cli"])).platform_calls.skipped).toEqual(["run taste doctor --install-speech"]);
      expect((await dump("mixed", ["--setup-press", "screen_recording.open_settings"])).platform_calls.skipped[0]).toContain("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
    });

    test("Connect shows the fixture's dry-run diff and installs nothing", async () => {
      const d = await dump("fresh", ["--setup-press", "claude.connect"]);
      expect(d.pressed.preview_files).toEqual(["/Users/test/.claude/settings.json"]);
      expect(d.platform_calls.skipped).toEqual([]);
    });

    test("copying chrome://extensions says what to do next and leaves the real clipboard alone", async () => {
      const d = await dump("mixed", ["--setup-press", "chrome_seen.copy_url"]);
      expect(d.pressed.note).toBe("Copied chrome://extensions. Paste it in Chrome's address bar.");
      expect(d.platform_calls.skipped).toEqual(["copy chrome://extensions"]);
    });

    test("a sandbox run without a fixture is guarded: the real taste is read, the app's own APIs are not called", async () => {
      const d = (await app(["--setup-dump", "--setup-press", "screen_recording.request"], { TASTE_BIN: realTaste() })).json<any>();
      expect(d.source).toBe("taste (guarded)");
      expect(rowOf(d, "screen_recording").state).toBe("unknown_from_cli");
      expect(d.pressed.found).toBe(false);
      noTcc(d);
    });

    test("the app reaches CGPreflight and SMAppService only through the call log", () => {
      const src = (f: string) => readFileSync(join(SETUP_DIR, f), "utf8");
      const outside = readdirSync(SETUP_DIR).filter((f) => f !== "SetupBackend.swift");
      for (const f of outside) expect(src(f)).not.toMatch(/CGPreflightScreenCaptureAccess|CGRequestScreenCaptureAccess|SMAppService/);
      const backend = src("SetupBackend.swift");
      expect(backend.match(/CGPreflightScreenCaptureAccess\(\)/g)?.length).toBe(1);
      expect(backend).toMatch(/CallLog\.shared\.tccCall\(\)\n\s+if CGPreflightScreenCaptureAccess/);
      expect(backend).toMatch(/guard isLive else \{ return CallLog\.shared\.skip\("request screen recording"\) \}/);
    });
  });

  test("the copy has no em or en dash and no exclamation mark", async () => {
    const bad = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}!]`);
    for (const name of ["fresh", "mixed", "ready", "sandbox"]) {
      const d = await dump(name);
      const strings: string[] = d.rows.flatMap((r: any) => [r.label, r.detail, r.state_word, ...r.notes, ...r.buttons.map((b: any) => b.title)]);
      for (const s of [...strings, d.summary]) expect(s).not.toMatch(bad);
    }
  });

  test("lightwell://setup opens the checklist and nothing else does", async () => {
    const route = async (u: string) => (await app(["--setup-route", u])).json<any>().opens_setup;
    expect(await route("lightwell://setup")).toBe(true);
    expect(await route("LIGHTWELL://Setup")).toBe(true);
    expect(await route("lightwell://open")).toBe(false);
    expect(await route("https://setup")).toBe(false);
  });

  test("the checklist opens on the first launch only, once per state folder", async () => {
    const first = (await app(["--setup-first-launch"])).json<any>();
    expect(first.first_launch).toBe(true);
    expect(first.marker.startsWith(sb.state)).toBe(true);
    expect((await app(["--setup-first-launch"])).json<any>().first_launch).toBe(false);
  });

  test("Info.plist registers the lightwell scheme that the URL handler serves", () => {
    const plist = JSON.parse(Bun.spawnSync(["plutil", "-convert", "json", "-o", "-", join(SWIFT_DIR, "Info.plist")], { stdout: "pipe" }).stdout.toString());
    expect(plist.CFBundleURLTypes[0].CFBundleURLSchemes).toEqual(["lightwell"]);
    expect(readFileSync(join(SWIFT_DIR, "AppDelegate.swift"), "utf8")).toMatch(/func application\(_ application: NSApplication, open urls: \[URL\]\)/);
  });
});

describe("setup checklist: child PATH, action allowlists, launch policy, Shortcut link field", () => {
  const fx = (name: string) => join(SETUP_FIXTURES, `${name}.json`);
  const LAUNCHD_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  const pathOf = (file: string) => readFileSync(file, "utf8").trim().split("\n").pop()!.split(":");
  const expectFull = (parts: string[], home: string) => {
    for (const d of ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", `${home}/.bun/bin`, `${home}/.local/bin`, `${home}/.claude/local`, "/usr/bin", "/bin"]) expect(parts).toContain(d);
    expect(new Set(parts).size).toBe(parts.length);
    expect(parts.indexOf("/opt/homebrew/bin")).toBeLessThan(parts.indexOf("/usr/bin"));
  };

  test("the supervised daemon gets the Homebrew, bun and local folders in front of a LaunchServices PATH", async () => {
    const out = join(sb.state, "stub-path.txt");
    const stub = script("taste", `echo "$PATH" > "${out}"\nsleep 3`);
    await withApp({ TASTE_BIN: stub, PATH: `/usr/local/bin:${LAUNCHD_PATH}`, HOME: sb.fakeHome }, async () => {
      expect(await until(() => existsSync(out), 5000)).toBeTruthy();
      expectFull(pathOf(out), sb.fakeHome);
    });
  }, 20_000);

  test("every taste call the app makes (runTaste) gets the same PATH", async () => {
    const out = join(sb.state, "stub-path-run.txt");
    const stub = script("taste", `echo "$PATH" >> "${out}"\nexit 1`);
    await app(["--simulate", "capture-clipboard", "--text", "path check", "--no-ui"], { TASTE_BIN: stub, PATH: LAUNCHD_PATH, HOME: sb.fakeHome });
    expectFull(pathOf(out), sb.fakeHome);
  });

  const craftedFixture = async (mutate: (rows: Record<string, any>) => void, press?: string) => {
    const base = JSON.parse(readFileSync(fx("fresh"), "utf8"));
    const rows = Object.fromEntries(base.rows.map((r: any) => [r.id, r]));
    mutate(rows);
    const f = join(sb.root, `crafted-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(f, JSON.stringify(base));
    const r = await app(["--setup-dump", "--setup-fixture", f, ...(press ? ["--setup-press", press] : [])], { TASTE_EXTENSION_DIR: "/Users/test/lightwell/extension" });
    return r.json<any>();
  };
  const row = (d: any, id: string) => d.rows.find((r: any) => r.id === id);
  const REFUSAL = "This action is not available.";

  test("the crafted fixture (Calculator file URL, uninstall everything --apply) renders disabled and runs nothing", async () => {
    const r = await app(["--setup-dump", "--setup-fixture", fx("crafted")], { TASTE_EXTENSION_DIR: "/Users/test/lightwell/extension" });
    const d = r.json<any>();
    for (const id of ["phone_inbox", "chrome_host", "chrome_seen", "speech", "claude"]) {
      expect(row(d, id).detail).toBe(REFUSAL);
      const blocked = row(d, id).buttons.filter((b: any) => !b.enabled);
      expect(blocked.length).toBeGreaterThan(0);
    }
    expect(row(d, "chrome_host").buttons[0].enabled).toBe(false);
    expect(row(d, "claude").buttons[0].enabled).toBe(false);
    for (const press of ["phone_inbox.open", "chrome_host.cli", "claude.connect", "chrome_seen.reveal", "speech.cli"]) {
      const p = (await app(["--setup-dump", "--setup-fixture", fx("crafted"), "--setup-press", press], { TASTE_EXTENSION_DIR: "/Users/test/lightwell/extension" })).json<any>();
      expect(p.platform_calls.skipped).toEqual([]);
      expect(p.pressed.error ?? p.pressed.note).toBe(REFUSAL);
    }
  });

  test("the consent preview refuses a tool that is not on the list", async () => {
    for (const tool of ["all", "--home=/tmp/x", "chrome"]) {
      const d = await craftedFixture((rows) => (rows.claude.action = { kind: "cli", label: "Connect", args: ["install", tool] }), "claude.connect");
      expect(d.pressed.error).toBe(REFUSAL);
      expect(d.pressed.preview_files).toBeUndefined();
    }
    const ok = await craftedFixture(() => {}, "claude.connect");
    expect(ok.pressed.preview_files).toEqual(["/Users/test/.claude/settings.json"]);
  });

  test("taste commands: only install <tool|chrome|shim>, doctor --install-speech, setup shortcut-url and open pass", async () => {
    const cases: [string[], boolean][] = [
      [["install", "chrome"], true],
      [["install", "shim"], true],
      [["install", "claude"], true],
      [["install", "everything"], false],
      [["install", "claude", "--home", "/tmp/x"], false],
      [["uninstall", "everything", "--apply"], false],
      [["doctor", "--install-speech"], true],
      [["doctor", "--fix"], false],
      [["setup", "shortcut-url", "--clear"], true],
      [["setup", "shortcut-url", "https://www.icloud.com/shortcuts/abc"], true],
      [["setup", "status"], false],
      [["open"], true],
      [["add", "/etc/passwd"], false],
    ];
    for (const [args, ok] of cases) {
      const d = await craftedFixture((rows) => (rows.shim.action = { kind: "cli", label: "Install", args }), "shim.cli");
      expect(d.pressed.error).toBe(ok ? undefined : REFUSAL);
      expect(d.platform_calls.skipped).toEqual(ok ? [`run taste ${args.join(" ")}`] : []);
      const b = row(d, "shim").buttons[0];
      expect(b.enabled).toBe(ok);
    }
  });

  test("open actions: https, System Settings links and paths inside the library, state folder or Resources pass", async () => {
    const targets: [string, boolean][] = [
      ["https://www.icloud.com/shortcuts/abc", true],
      ["x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture", true],
      ["http://www.icloud.com/shortcuts/abc", false],
      ["file:///System/Applications/Calculator.app", false],
      ["chrome://extensions", false],
      ["javascript:alert(1)", false],
      ["/System/Applications/Calculator.app", false],
      [join(sb.state, "x"), true],
      [join(sb.state, "..", "..", "etc"), false],
      ["/Users/test/lightwell/extension/src", true],
    ];
    for (const [target, ok] of targets) {
      const d = await craftedFixture((rows) => (rows.phone_inbox.action = { kind: "open", label: "Open it", target }), "phone_inbox.open");
      const b = row(d, "phone_inbox").buttons[0];
      expect([target, b.enabled]).toEqual([target, ok]);
      expect(d.platform_calls.skipped.length).toBe(ok ? 1 : 0);
    }
  });

  test("--setup-fixture and the other --setup- test flags skip the login item and the first-launch marker", async () => {
    const clean = { ...sb.env, TASTE_HOME: "", TASTE_STATE: "" };
    const policy = async (args: string[]) => {
      const proc = Bun.spawn([APP_BIN, "--setup-launch-policy", ...args], { cwd: ROOT, env: clean, stdout: "pipe", stderr: "pipe" });
      procs.push(proc);
      return JSON.parse((await new Response(proc.stdout).text()).trim());
    };
    expect(await policy(["--setup-fixture", fx("fresh")])).toEqual({ setup_test_run: true, login_item: "skipped", first_launch_marker: "untouched" });
    expect(await policy([])).toEqual({ setup_test_run: false, login_item: "allowed", first_launch_marker: "allowed" });
    const sandboxed = (await app(["--setup-launch-policy"])).json<any>();
    expect(sandboxed).toMatchObject({ login_item: "skipped" });
    const src = readFileSync(join(SWIFT_DIR, "AppDelegate.swift"), "utf8");
    expect(src).toMatch(/if isSetupTestRun\(env, argv\) \{[\s\S]*\} else \{\s+LoginItem\.registerByDefault\(env\)\s+if SetupFirstLaunch\.consume\(env\)/);
  });

  describe("Shortcut link field", () => {
    const LINK = "https://www.icloud.com/shortcuts/0123456789abcdef";
    const press = async (id: string, extra: string[] = [], name = "fresh") => (await app(["--setup-dump", "--setup-fixture", fx(name), "--setup-press", id, ...extra], { TASTE_EXTENSION_DIR: "/Users/test/lightwell/extension" })).json<any>();

    test("the phone row has a field with the plain prompt and a Save button", async () => {
      const d = (await app(["--setup-dump", "--setup-fixture", fx("fresh")])).json<any>();
      expect(row(d, "phone_inbox").field).toMatchObject({ placeholder: "Paste your Shortcut's iCloud link here", value: LINK.replace("0123456789abcdef", "abc123") });
      expect(row(d, "phone_inbox").buttons.map((b: any) => b.title)).toContain("Save");
    });

    test("Save calls `taste setup shortcut-url <link>`, recorded under SC7", async () => {
      const d = await press("phone_inbox.save_link", ["--setup-value", `  ${LINK} `]);
      expect(d.pressed.error).toBeUndefined();
      expect(d.platform_calls.skipped).toEqual([`run taste setup shortcut-url ${LINK}`]);
      expect(d.platform_calls.tcc + d.platform_calls.service_management).toBe(0);
    });

    test("Remove link calls --clear, and an empty field asks for the link without running anything", async () => {
      expect((await press("phone_inbox.clear_link")).platform_calls.skipped).toEqual(["run taste setup shortcut-url --clear"]);
      const empty = await press("phone_inbox.save_link", ["--setup-value", "   "]);
      expect(empty.pressed.error).toBe("Paste the link first.");
      expect(empty.platform_calls.skipped).toEqual([]);
    });

    test("a link that starts with a dash is refused before it reaches the CLI", async () => {
      const d = await press("phone_inbox.save_link", ["--setup-value", "--home=/tmp/x"]);
      expect(d.pressed.error).toBe(REFUSAL);
      expect(d.platform_calls.skipped).toEqual([]);
    });
  });
});
