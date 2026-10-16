// @dr DR-26
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { pidAlive } from "../../src/daemon/info.ts";
import { startDaemonProcess, startTestDaemon, freePort, raw } from "../daemon-helpers.ts";
import { ROOT, fixture, sandbox, taste, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
const strays: number[] = [];
beforeEach(() => void (sb = sandbox()));
afterEach(() => {
  for (const pid of strays.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
  sb.cleanup();
});

const tasteCommand = (): string[] => (process.env.TASTE_BIN ? [process.env.TASTE_BIN] : [process.execPath, join(ROOT, "src", "cli", "main.ts")]);

// `daemon run --supervised` as a child of a shell that stands in for the app, so a test can kill the "app".
async function startSupervised(env: Record<string, string> = {}) {
  const port = await freePort();
  const parent = Bun.spawn(["/bin/sh", "-c", '"$@" & wait', "sh", ...tasteCommand(), "daemon", "run", "--supervised"], {
    cwd: ROOT,
    env: { ...sb.env, TASTE_PORT: String(port), TASTE_NO_ENRICH: "1", ...env },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  strays.push(parent.pid);
  const infoFile = join(sb.state, "daemon.json");
  const deadline = Date.now() + 15_000;
  let info: { pid: number; port: number; supervisor?: string } | null = null;
  while (Date.now() < deadline && !info) {
    try {
      const got = JSON.parse(readFileSync(infoFile, "utf8"));
      if ((await raw(got.port, { path: "/health" })).status === 200) info = got;
    } catch {
      await Bun.sleep(50);
    }
  }
  if (!info) throw new Error("supervised daemon did not start");
  strays.push(info.pid);
  return { parent, pid: info.pid, port: info.port, info };
}

// Holds an exclusive flock on a file the way Lightwell.app holds app.lock, until the returned process is killed.
async function holdLock(file: string) {
  const proc = Bun.spawn(["/usr/bin/perl", "-e", 'use Fcntl ":flock"; open(F, "+<", $ARGV[0]) or die; flock(F, LOCK_EX | LOCK_NB) or die; $| = 1; print "held\\n"; sleep 60;', file], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  strays.push(proc.pid);
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  const first = await reader.read();
  if (!new TextDecoder().decode(first.value).includes("held")) throw new Error("could not take the lock");
  return proc;
}

async function waitDead(pid: number, ms: number): Promise<number> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (!pidAlive(pid)) return Date.now() - t0;
    await Bun.sleep(50);
  }
  return -1;
}

describe("daemon commands", () => {
  test("status, open and doctor know whether the daemon is up", async () => {
    const down = await taste(sb, ["daemon", "status"]);
    expect(down.code).toBe(4);
    expect(down.stdout).toContain("not running");
    expect((await taste(sb, ["open", "--print"])).code).toBe(4);
    expect((await taste(sb, ["doctor", "--json"])).json().daemon).toEqual({ running: false });

    const dm = await startDaemonProcess(sb);
    try {
      const up = await taste(sb, ["daemon", "status", "--json"], { env: { TASTE_PORT: String(dm.port) } });
      expect(up.code).toBe(0);
      expect(up.json()).toMatchObject({ running: true, port: dm.port, launchd: false });
      expect((await taste(sb, ["daemon", "status"])).stdout).toContain(`port ${dm.port}`);

      const url = (await taste(sb, ["open", "--print"])).stdout.trim();
      expect(url).toBe(`http://127.0.0.1:${dm.port}/auth?t=${dm.token}`);
      const landed = await raw(dm.port, { path: url.replace(`http://127.0.0.1:${dm.port}`, "") });
      expect(landed.status).toBe(302);

      const made = await taste(sb, ["add", "--text", "open me", "--json"]);
      const withFrame = (await taste(sb, ["open", "--print", made.json().uid])).stdout.trim();
      expect(withFrame).toBe(`${url}#/f/${made.json().uid}`);

      const doc = (await taste(sb, ["doctor", "--json"])).json();
      expect(doc.daemon).toMatchObject({ running: true, pid: dm.proc.pid, port: dm.port });
      expect((await taste(sb, ["doctor"])).stdout).toContain(`daemon   running (pid ${dm.proc.pid}, port ${dm.port})`);
    } finally {
      await dm.stop();
    }
    expect((await taste(sb, ["daemon", "status"])).code).toBe(4);
  });

  test("a busy port moves the daemon to the next free one and says where in daemon.json", async () => {
    const blocker = createServer();
    const taken = await freePort();
    await new Promise<void>((r) => blocker.listen(taken, "127.0.0.1", () => r()));
    try {
      const td = await startTestDaemon(sb, { port: taken });
      try {
        expect(td.port).toBeGreaterThan(taken);
        const info = JSON.parse(readFileSync(join(sb.state, "daemon.json"), "utf8"));
        expect(info).toMatchObject({ port: td.port, pid: process.pid });
        expect((await raw(td.port, { path: "/health" })).status).toBe(200);
        expect((await raw(td.port, { path: "/api/clips", headers: { host: `127.0.0.1:${taken}`, authorization: `Bearer ${td.token}` } })).status).toBe(421);
      } finally {
        await td.stop();
      }
    } finally {
      blocker.close();
    }
  });

  test("the CLI digest answers through the daemon when it is up and from the files when it is not", async () => {
    await taste(sb, ["add", fixture("dusk-grain.png"), "--title", "warm dusk poster", "--note", "warm"]);
    const direct = await taste(sb, ["digest", "--for", "warm dusk poster", "--json"]);
    expect(direct.code).toBe(0);
    expect(direct.json().text).toContain("warm dusk poster");
    expect(direct.json().sheet_id).toBeTruthy();

    const dm = await startDaemonProcess(sb);
    try {
      const viaDaemon = await taste(sb, ["digest", "--for", "warm dusk poster", "--json", "--save"], { env: { TASTE_PORT: String(dm.port) } });
      expect(viaDaemon.code).toBe(0);
      const sheets = (await dm.get("/api/sheets")).json().items as Array<{ id: string; harness: string }>;
      expect(sheets.some((s) => s.id === viaDaemon.json().sheet_id && s.harness === "cli")).toBe(true);
      expect(sheets.some((s) => s.id === direct.json().sheet_id)).toBe(false);
    } finally {
      await dm.stop();
    }
    expect((await taste(sb, ["digest"])).code).toBe(2);
    expect((await taste(sb, ["digest", "--for", "x", "--max", "9"])).code).toBe(2);
    expect((await taste(sb, ["digest", "--for", "x", "--harness", "vim"])).code).toBe(2);
    const plain = await taste(sb, ["digest", "--for", "warm dusk poster"]);
    expect(plain.stdout.split("\n")[0]).toMatch(/^Lightwell: 1 reference, run `taste why`$/);
  });
});

describe("supervised mode", () => {
  test("the daemon records the app as its supervisor and stops within 3 s of its parent dying", async () => {
    const sup = await startSupervised();
    expect(sup.info.supervisor).toBe("app");
    const h = (await raw(sup.port, { path: "/health" })).json();
    expect(h).toMatchObject({ ok: true, paused: false, supervisor: "app" });
    expect(pidAlive(sup.pid)).toBe(true);

    process.kill(sup.parent.pid, "SIGKILL");
    const took = await waitDead(sup.pid, 3000);
    expect(took).toBeGreaterThanOrEqual(0);
    expect(existsSync(join(sb.state, "daemon.json"))).toBe(false);
  }, 30_000);

  test("stop under the app writes the pause flag and never calls launchctl; start clears it", async () => {
    const bin = join(sb.root, "bin");
    const log = join(sb.root, "launchctl.log");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "launchctl"), `#!/bin/sh\necho "$@" >> "${log}"\nexit 1\n`);
    chmodSync(join(bin, "launchctl"), 0o755);
    const env = { PATH: `${bin}:${process.env.PATH ?? ""}` };

    const sup = await startSupervised(env);
    const status = (await taste(sb, ["daemon", "status", "--json"], { env })).json();
    expect(status).toMatchObject({ running: true, paused: false, supervisor: "app" });

    const stop = await taste(sb, ["daemon", "stop"], { env });
    expect(stop.code).toBe(0);
    expect(existsSync(join(sb.state, "daemon.paused"))).toBe(true);
    expect(await waitDead(sup.pid, 3000)).toBeGreaterThanOrEqual(0);
    const calls = existsSync(log) ? readFileSync(log, "utf8") : "";
    expect(calls).not.toMatch(/bootout|bootstrap|kickstart/);

    const down = await taste(sb, ["daemon", "status", "--json"], { env });
    expect(down.code).toBe(4);
    expect(down.json()).toMatchObject({ running: false, paused: true });
    expect((await taste(sb, ["daemon", "status"], { env })).stdout).toContain("(paused)");

    const start = await taste(sb, ["daemon", "start"], { env });
    expect(start.code).toBe(0);
    expect(existsSync(join(sb.state, "daemon.paused"))).toBe(false);
    expect(existsSync(log) ? readFileSync(log, "utf8") : "").not.toMatch(/bootout|bootstrap|kickstart/);
  }, 30_000);

  test("a second supervised daemon for the same state folder exits with 7", async () => {
    const sup = await startSupervised();
    const second = await taste(sb, ["daemon", "run", "--supervised"], { env: { TASTE_PORT: String(await freePort()) } });
    expect(second.code).toBe(7);
    expect(pidAlive(sup.pid)).toBe(true);
  }, 30_000);

  test("a supervised daemon whose app already died exits at once instead of holding the state folder", async () => {
    const gone = Bun.spawn(["/usr/bin/true"]);
    await gone.exited;
    const late = await taste(sb, ["daemon", "run", "--supervised", "--parent-pid", String(gone.pid)], { env: { TASTE_PORT: String(await freePort()) } });
    expect(late.code).toBe(0);
    expect(existsSync(join(sb.state, "daemon.json"))).toBe(false);

    // Orphaned before it read its parent: the shell exits at once, so the daemon's ppid is 1.
    Bun.spawn(["/bin/sh", "-c", '"$@" &', "sh", ...tasteCommand(), "daemon", "run", "--supervised"], {
      cwd: ROOT,
      env: { ...sb.env, TASTE_PORT: String(await freePort()), TASTE_NO_ENRICH: "1" },
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    });
    await Bun.sleep(3000);
    expect(existsSync(join(sb.state, "daemon.json"))).toBe(false);
    expect((await taste(sb, ["daemon", "status"])).code).toBe(4);
  }, 30_000);

  test("--parent-pid names the process to watch, and the daemon stops when it dies", async () => {
    const app = Bun.spawn(["/bin/sleep", "60"]);
    strays.push(app.pid);
    const port = await freePort();
    const sh = Bun.spawn(["/bin/sh", "-c", '"$@" & wait', "sh", ...tasteCommand(), "daemon", "run", "--supervised", "--parent-pid", String(app.pid)], {
      cwd: ROOT,
      env: { ...sb.env, TASTE_PORT: String(port), TASTE_NO_ENRICH: "1" },
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    });
    strays.push(sh.pid);
    let pid = 0;
    for (let i = 0; i < 300 && !pid; i++) {
      try {
        pid = JSON.parse(readFileSync(join(sb.state, "daemon.json"), "utf8")).pid;
      } catch {
        await Bun.sleep(50);
      }
    }
    expect(pid).toBeGreaterThan(0);
    strays.push(pid);
    await Bun.sleep(1500);
    expect(pidAlive(pid)).toBe(true);
    app.kill("SIGKILL");
    expect(await waitDead(pid, 3000)).toBeGreaterThanOrEqual(0);
  }, 30_000);

  test("stop while the app is between daemon restarts still pauses and skips launchctl", async () => {
    const bin = join(sb.root, "bin");
    const log = join(sb.root, "launchctl.log");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "launchctl"), `#!/bin/sh\necho "$@" >> "${log}"\nexit 1\n`);
    chmodSync(join(bin, "launchctl"), 0o755);
    const env = { PATH: `${bin}:${process.env.PATH ?? ""}` };
    const lock = join(sb.state, "app.lock");
    const unrelated = Bun.spawn(["/bin/sleep", "60"]);
    strays.push(unrelated.pid);

    // A pid in app.lock that nothing locks (a recycled pid) is not the app.
    writeFileSync(lock, `${unrelated.pid}\n`);
    const stale = await taste(sb, ["daemon", "stop"], { env });
    expect(stale.stdout).toContain("was not loaded");
    expect(existsSync(join(sb.state, "daemon.paused"))).toBe(false);

    rmSync(log, { force: true });
    const app = await holdLock(lock);
    const stop = await taste(sb, ["daemon", "stop"], { env });
    expect(stop.code).toBe(0);
    expect(existsSync(join(sb.state, "daemon.paused"))).toBe(true);
    expect(existsSync(log) ? readFileSync(log, "utf8") : "").not.toMatch(/bootout|bootstrap|kickstart/);

    app.kill("SIGKILL");
    await app.exited;
    expect((await taste(sb, ["daemon", "start"], { env })).code).toBe(0);
    expect(existsSync(join(sb.state, "daemon.paused"))).toBe(false);
  }, 30_000);

  test("a sandboxed run never touches the owner's launchd labels, with or without a label set", async () => {
    const bin = join(sb.root, "bin");
    const log = join(sb.root, "launchctl.log");
    const plists = join(sb.root, "LaunchAgents");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "launchctl"), `#!/bin/sh\necho "$@" >> "${log}"\n[ "$1" = print ] && exit 1\nexit 0\n`);
    chmodSync(join(bin, "launchctl"), 0o755);
    const env = { PATH: `${bin}:${process.env.PATH ?? ""}`, TASTE_DAEMON_LABEL: "", TASTE_LAUNCHCTL: join(bin, "launchctl") };
    const real = /com\.lightwell\.(daemon|agent)(\s|$|\.plist)/m;
    const calls = () => (existsSync(log) ? readFileSync(log, "utf8") : "");

    for (const args of [["install", "--plist-dir", plists], ["start", "--plist-dir", plists], ["stop"], ["status"], ["uninstall", "--plist-dir", plists]]) {
      const r = await taste(sb, ["daemon", ...args], { env });
      expect([0, 4]).toContain(r.code);
    }
    expect(calls()).toContain("com.lightwell.daemon.test");
    expect(calls()).not.toMatch(real);

    for (const label of ["com.lightwell.daemon", "com.lightwell.agent"]) {
      for (const args of [["install", "--plist-dir", plists], ["start", "--plist-dir", plists], ["stop"], ["uninstall", "--plist-dir", plists]]) {
        const r = await taste(sb, ["daemon", ...args, "--label", label], { env });
        expect(r.code).toBe(7);
      }
      expect(existsSync(join(plists, `${label}.plist`))).toBe(false);
    }
    expect(calls()).not.toMatch(real);
  }, 60_000);

  test("a daemon started by hand reports no supervisor", async () => {
    const dm = await startDaemonProcess(sb);
    try {
      expect(JSON.parse(readFileSync(join(sb.state, "daemon.json"), "utf8")).supervisor).toBe("none");
      expect((await dm.get("/health")).json()).toMatchObject({ paused: false, supervisor: "none" });
    } finally {
      await dm.stop();
    }
  });
});

describe("GET /health fields for the menu-bar icon", () => {
  test("paused, supervisor, developing, queue, failed_recent and phone", async () => {
    const inbox = join(sb.root, "phone-in");
    mkdirSync(inbox);
    for (const f of ["a.png", "b.jpg", "c.png.crdownload", "a.png.lightwell.json", ".DS_Store", ".d.png.icloud"]) writeFileSync(join(inbox, f), "x");
    const saved = process.env.TASTE_PHONE_INBOX;
    process.env.TASTE_PHONE_INBOX = inbox;
    const td = await startTestDaemon(sb, { phoneInbox: null, supervisor: "launchd" });
    try {
      const idle = (await td.get("/health")).json();
      expect(Object.keys(idle).sort()).toEqual(["developing", "failed_recent", "ok", "paused", "phone", "queue", "supervisor", "uptime_ms", "version"]);
      expect(idle).toMatchObject({ ok: true, paused: false, supervisor: "launchd", developing: 0, failed_recent: 0, phone: 3, queue: { retry: 0, stuck: 0, enrich: 0 } });

      const open = { version: 1, done: false, stages: {} };
      const fresh = seedFrame(td.paths, { title: "still developing", fm: { state: "developing", enrich: open } });
      const failed = seedFrame(td.paths, { title: "failed lately", fm: { state: "failed", enrich: open } });
      const old = seedFrame(td.paths, { title: "failed long ago", daysAgo: 20, fm: { state: "failed", enrich: open } });
      for (const f of [fresh, failed, old]) td.handle.d.indexRel(f.rel);
      writeFileSync(join(sb.state, "daemon.paused"), "x\n");

      const busy = (await td.get("/health")).json();
      expect(busy).toMatchObject({ paused: true, developing: 1, failed_recent: 1 });
    } finally {
      if (saved === undefined) delete process.env.TASTE_PHONE_INBOX;
      else process.env.TASTE_PHONE_INBOX = saved;
      await td.stop();
    }
  });
});
