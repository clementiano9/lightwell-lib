// @dr DR-02, DR-06, DR-01, DR-26
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ensureBuilt, TASTE_DIST } from "../build-helpers.ts";
import { fixture, frameFiles, ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";
import { parseFrameText } from "../../src/core/frame.ts";
import { EXTENSION_ORIGIN } from "../../src/native-host/identity.ts";

beforeAll(ensureBuilt, 180_000);

let sb: Sandbox;
let domain: string;
beforeEach(() => {
  sb = sandbox();
  domain = `com.lightwell.test.screencapture.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
});

// `defaults delete` leaves an empty plist behind in ~/Library/Preferences. Only files named like this test's own domains are
// ever removed there, and only when the process that made them is gone (another test run may be using its own right now).
const PREFS = join(homedir(), "Library", "Preferences");
const OWN_PLIST = /^com\.lightwell\.test\.screencapture\.(\d+)\.[a-z0-9]+\.plist$/;
const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
function sweepTestPlists(): void {
  let names: string[] = [];
  try {
    names = readdirSync(PREFS);
  } catch {
    return;
  }
  for (const name of names) {
    const m = OWN_PLIST.exec(name);
    if (m && !processAlive(Number(m[1]))) rmSync(join(PREFS, name), { force: true });
  }
}

afterEach(() => {
  Bun.spawnSync(["defaults", "delete", domain], { stdout: "ignore", stderr: "ignore" });
  if (OWN_PLIST.test(`${domain}.plist`)) rmSync(join(PREFS, `${domain}.plist`), { force: true });
  sb.cleanup();
});
afterAll(() => {
  sweepTestPlists();
  try {
    rmdirSync(join(homedir(), "Library", "Caches", "Lightwell"));
  } catch {
    /* not there, or not empty: leave it */
  }
});

// Every install runs with --bin pointing at the compiled binary so wrappers and workflows run it, not bun.
async function run(args: string[], env: Record<string, string> = {}) {
  return taste(sb, args, { env: { TASTE_BIN: TASTE_DIST, TASTE_DEFAULTS_DOMAIN: domain, ...env } });
}
const files = (dir: string): string[] => {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
};
const defaultsRead = (): string | null => {
  const p = Bun.spawnSync(["defaults", "read", domain, "location"], { stdout: "pipe", stderr: "pipe" });
  return p.exitCode === 0 ? p.stdout.toString().trim() : null;
};

// What an install from before Lightwell.app wrote, planted by hand because `install hotkey` and `install finder` no longer write anything.
function plantRecord(key: string, record: Record<string, unknown>): void {
  mkdirSync(sb.state, { recursive: true });
  const file = join(sb.state, "install-capture.json");
  const store = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { version: 1, installs: {} };
  store.installs[key] = { home: sb.fakeHome, bin: TASTE_DIST, installed_at: new Date().toISOString(), ...record };
  writeFileSync(file, JSON.stringify(store));
}
function plantLegacyAgent(): { plist: string; app: string } {
  const plist = join(sb.fakeHome, "Library/LaunchAgents/com.lightwell.agent.plist");
  const app = join(sb.fakeHome, "Applications/Lightwell Agent.app");
  mkdirSync(join(sb.fakeHome, "Library/LaunchAgents"), { recursive: true });
  mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
  writeFileSync(plist, "<plist/>\n");
  writeFileSync(join(app, "Contents/MacOS/lightwell-agent"), "x");
  plantRecord(`hotkey:${sb.fakeHome}`, { files: [{ path: plist, created_file: true, backup: null }], dirs: [join(sb.fakeHome, "Library"), join(sb.fakeHome, "Applications")], app, launchd: { label: "com.lightwell.agent", plist, loaded: false } });
  return { plist, app };
}
function plantLegacyWorkflow(): string {
  const root = join(sb.fakeHome, "Library/Services/Keep in Lightwell.workflow/Contents");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "Info.plist"), "<plist/>\n");
  writeFileSync(join(root, "document.wflow"), "<plist/>\n");
  plantRecord(`finder:${sb.fakeHome}`, { files: [join(root, "Info.plist"), join(root, "document.wflow")].map((path) => ({ path, created_file: true, backup: null })), dirs: [join(sb.fakeHome, "Library")] });
  return root;
}

describe("taste install chrome", () => {
  test("writes an executable wrapper and a host manifest whose single origin is the computed extension id", async () => {
    const r = await run(["install", "chrome", "--home", sb.fakeHome, "--json"]);
    expect(r.code).toBe(0);
    const j = r.json<any>();
    expect(j.extension_id).toBe(j.computed_from_key);
    expect(j.extension_id).toMatch(/^[a-p]{32}$/);
    const manifest = JSON.parse(readFileSync(j.host_manifest, "utf8"));
    expect(j.host_manifest).toBe(join(sb.fakeHome, "Library/Application Support/Google/Chrome/NativeMessagingHosts/com.lightwell.taste.json"));
    expect(manifest).toMatchObject({ name: "com.lightwell.taste", type: "stdio", allowed_origins: [`chrome-extension://${j.extension_id}/`] });
    expect(manifest.path).toBe(join(sb.fakeHome, ".local/bin/taste-native-host"));
    expect(statSync(manifest.path).mode & 0o111).not.toBe(0);
    expect(j.extension_dir).toBe(join(ROOT, "extension"));
  });

  test("Chrome's own chain works: the installed wrapper starts the host, which keeps the page", async () => {
    const j = (await run(["install", "chrome", "--home", sb.fakeHome, "--json"])).json<any>();
    const proc = Bun.spawn([j.wrapper, EXTENSION_ORIGIN], { env: sb.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    const body = Buffer.from(JSON.stringify({ v: 1, kind: "page", url: "https://example.com/wrapped", title: "Wrapped", text: "", src: "", page_url: "https://example.com/wrapped", og_image: "", shot_b64: null }));
    const head = Buffer.alloc(4);
    head.writeUInt32LE(body.length, 0);
    proc.stdin.write(Buffer.concat([head, body]));
    await proc.stdin.end();
    const out = Buffer.from(await new Response(proc.stdout).arrayBuffer());
    expect(JSON.parse(out.subarray(4).toString()).ok).toBe(true);
    expect(await proc.exited).toBe(0);
    expect(frameFiles(sb).length).toBe(1);
  });

  test("installing twice changes nothing the second time; --dry-run writes nothing and shows a diff", async () => {
    await run(["install", "chrome", "--home", sb.fakeHome, "--json"]);
    const before = files(sb.fakeHome).map((f) => [f, readFileSync(f, "utf8")]);
    const again = (await run(["install", "chrome", "--home", sb.fakeHome, "--json"])).json<any>();
    expect(again.changes.every((c: any) => c.action === "unchanged")).toBe(true);
    expect(files(sb.fakeHome).map((f) => [f, readFileSync(f, "utf8")])).toEqual(before);

    const other = join(sb.root, "dry-home");
    const dry = (await run(["install", "chrome", "--home", other, "--dry-run", "--json"])).json<any>();
    expect(dry.dry_run).toBe(true);
    expect(dry.diff.split("\n").filter((l: string) => l.startsWith("+++ ")).length).toBeGreaterThanOrEqual(2);
    expect(existsSync(other)).toBe(false);
  });

  test("uninstall removes what install created, folders included, and puts back a manifest that was already there", async () => {
    const dir = join(sb.fakeHome, "Library/Application Support/Google/Chrome/NativeMessagingHosts");
    mkdirSync(dir, { recursive: true });
    const prior = join(dir, "com.lightwell.taste.json");
    writeFileSync(prior, '{"name":"com.lightwell.taste","note":"mine"}\n');
    await run(["install", "chrome", "--home", sb.fakeHome, "--json"]);
    expect(readFileSync(prior, "utf8")).toContain("allowed_origins");
    await run(["uninstall", "chrome", "--home", sb.fakeHome]);
    expect(readFileSync(prior, "utf8")).toBe('{"name":"com.lightwell.taste","note":"mine"}\n');
    expect(existsSync(join(sb.fakeHome, ".local"))).toBe(false);

    const fresh = join(sb.root, "fresh-home");
    await run(["install", "chrome", "--home", fresh]);
    await run(["uninstall", "chrome", "--home", fresh]);
    expect(existsSync(fresh)).toBe(false);
  });

  test("--browser and --manifest-dir choose where the host manifest goes", async () => {
    const brave = (await run(["install", "chrome", "--home", sb.fakeHome, "--browser", "brave", "--json"])).json<any>();
    expect(brave.host_manifest).toContain("BraveSoftware/Brave-Browser/NativeMessagingHosts");
    const dir = join(sb.root, "profile", "NativeMessagingHosts");
    const custom = (await run(["install", "chrome", "--home", sb.fakeHome, "--manifest-dir", dir, "--json"])).json<any>();
    expect(custom.host_manifest).toBe(join(dir, "com.lightwell.taste.json"));
    expect((await run(["install", "chrome", "--home", sb.fakeHome, "--browser", "netscape"])).code).toBe(2);
  });
});

describe("taste install raycast", () => {
  const fakeBin = (sb: Sandbox, clip: string) => {
    const dir = join(sb.root, "fakebin");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "pbpaste"), `#!/bin/sh\nprintf '%s' ${JSON.stringify(clip)}\n`);
    chmodSync(join(dir, "pbpaste"), 0o755);
    return dir;
  };

  test("copies the script into state/raycast with the binary baked in; it works with a bare PATH", async () => {
    const r = (await run(["install", "raycast", "--home", sb.fakeHome, "--json"])).json<any>();
    const script = join(sb.state, "raycast", "keep-in-lightwell.sh");
    expect(r.changes[0].file).toBe(script);
    expect(statSync(script).mode & 0o111).not.toBe(0);
    expect(readFileSync(script, "utf8")).toContain(`TASTE_BAKED='${TASTE_DIST}'`);
    const p = Bun.spawnSync(["/bin/bash", script, "warm dusk idea from raycast"], { env: { ...sb.env, PATH: "/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe" });
    expect(p.stdout.toString().trim()).toBe("kept · fresh");
    expect(p.exitCode).toBe(0);
  });

  test("the repo script keeps text, links, files and (with no argument) the clipboard, all via raycast", () => {
    const script = join(ROOT, "integrations", "raycast", "keep-in-lightwell.sh");
    const env = { ...sb.env, TASTE_BIN: TASTE_DIST };
    const call = (args: string[], pbpaste = "") => Bun.spawnSync(["/bin/bash", script, ...args], { env: { ...env, PATH: `${fakeBin(sb, pbpaste)}:/usr/bin:/bin` }, stdout: "pipe", stderr: "pipe" });
    expect(call(["a line of text"]).stdout.toString().trim()).toBe("kept · fresh");
    expect(call(["https://example.com/from-raycast"]).stdout.toString().trim()).toBe("kept · fresh");
    expect(call([fixture("night.png")]).stdout.toString().trim()).toBe("kept · fresh");
    expect(call([], "clipboard words the owner copied").stdout.toString().trim()).toBe("kept · fresh");
    expect(call(["a line of text"]).stdout.toString().trim()).toBe("already kept");
    const empty = call([], "   ");
    expect(empty.exitCode).toBe(1);
    expect(empty.stdout.toString()).toContain("nothing to keep");
    const fms = frameFiles(sb).map((f) => parseFrameText(readFileSync(join(sb.home, "frames", f), "utf8")).fm);
    expect(fms.length).toBe(4);
    expect(fms.every((f) => f.captured_via === "raycast")).toBe(true);
  });

  test("a capture that cannot be written says 'not kept, retrying' and exits 1", async () => {
    await taste(sb, ["add", "--text", "seed"]);
    chmodSync(join(sb.home, "frames"), 0o500);
    chmodSync(join(sb.home, "assets"), 0o500);
    try {
      const script = join(ROOT, "integrations", "raycast", "keep-in-lightwell.sh");
      const p = Bun.spawnSync(["/bin/bash", script, "text that cannot be written"], { env: { ...sb.env, TASTE_BIN: TASTE_DIST, PATH: "/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe" });
      expect(p.stdout.toString().trim()).toBe("not kept, retrying");
      expect(p.exitCode).toBe(1);
    } finally {
      chmodSync(join(sb.home, "frames"), 0o700);
      chmodSync(join(sb.home, "assets"), 0o700);
    }
  });

  test("uninstall removes the script and the folder", async () => {
    await run(["install", "raycast", "--home", sb.fakeHome]);
    await run(["uninstall", "raycast", "--home", sb.fakeHome]);
    expect(existsSync(join(sb.state, "raycast"))).toBe(false);
  });
});

describe("taste install finder", () => {
  test("the workflow in the repo is valid property lists", () => {
    const root = join(ROOT, "integrations", "macos", "Keep in Lightwell.workflow", "Contents");
    for (const f of ["Info.plist", "document.wflow"]) expect(Bun.spawnSync(["plutil", "-lint", join(root, f)], { stdout: "pipe" }).stdout.toString()).toContain(": OK");
  });

  test("install says it is replaced by Lightwell.app and writes nothing, with or without --dry-run", async () => {
    for (const extra of [[], ["--dry-run"]]) {
      const r = await run(["install", "finder", "--home", sb.fakeHome, ...extra]);
      expect(r.code).toBe(0);
      expect(r.stdout).toContain("replaced by Lightwell.app");
      expect(existsSync(sb.fakeHome) ? files(sb.fakeHome) : []).toEqual([]);
      expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
    }
  });

  test("uninstall still removes a workflow an older install recorded, and the Services folder it created", async () => {
    plantLegacyWorkflow();
    expect((await run(["uninstall", "finder", "--home", sb.fakeHome])).code).toBe(0);
    expect(files(sb.fakeHome)).toEqual([]);
    expect(existsSync(join(sb.fakeHome, "Library"))).toBe(false);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
  });
});

describe("taste install hotkey", () => {
  test("--screenshot-inbox is a usage error and nothing is written", async () => {
    Bun.spawnSync(["defaults", "write", domain, "location", "/tmp/old"]);
    const r = await run(["install", "hotkey", "--screenshot-inbox", "--home", sb.fakeHome]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("--screenshot-inbox was removed. Lightwell no longer changes macOS settings.");
    expect(defaultsRead()).toBe("/tmp/old");
    expect(existsSync(sb.fakeHome) ? files(sb.fakeHome) : []).toEqual([]);
  });

  test("uninstall still restores a defaults change recorded by an older install", async () => {
    Bun.spawnSync(["defaults", "write", domain, "location", join(sb.home, "inbox")]);
    const key = `hotkey:${sb.fakeHome}`;
    const record = { home: sb.fakeHome, bin: TASTE_DIST, installed_at: new Date().toISOString(), files: [], dirs: [], defaults: { domain, key: "location", old: "/tmp/old" } };
    mkdirSync(sb.state, { recursive: true });
    writeFileSync(join(sb.state, "install-capture.json"), JSON.stringify({ version: 1, installs: { [key]: record } }));
    const u = await run(["uninstall", "hotkey", "--home", sb.fakeHome]);
    expect(u.code).toBe(0);
    expect(defaultsRead()).toBe("/tmp/old");
  });

  test("install says it is replaced by Lightwell.app and writes nothing", async () => {
    const r = await run(["install", "hotkey", "--home", sb.fakeHome, "--json"]);
    expect(r.code).toBe(0);
    const j = r.json<any>();
    expect(j.notes.join(" ")).toContain("replaced by Lightwell.app");
    expect(j.changes).toEqual([]);
    expect(existsSync(sb.fakeHome) ? files(sb.fakeHome) : []).toEqual([]);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
    expect((await run(["install", "hotkey", "--home", sb.fakeHome])).stdout).toContain("replaced by Lightwell.app");
  });

  test("uninstall still removes the agent app and plist an older install recorded", async () => {
    const { plist, app } = plantLegacyAgent();
    expect((await run(["uninstall", "hotkey", "--home", sb.fakeHome, "--no-load"])).code).toBe(0);
    expect(existsSync(plist)).toBe(false);
    expect(existsSync(app)).toBe(false);
    expect(existsSync(sb.fakeHome) ? files(sb.fakeHome) : []).toEqual([]);
    expect(existsSync(join(sb.fakeHome, "Applications"))).toBe(false);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
  });

  test("--dry-run changes nothing, not even the defaults", async () => {
    const r = (await run(["install", "hotkey", "--dry-run", "--home", sb.fakeHome, "--json"])).json<any>();
    expect(r.dry_run).toBe(true);
    expect(defaultsRead()).toBeNull();
    expect(existsSync(sb.fakeHome) ? files(sb.fakeHome) : []).toEqual([]);
  });
});

describe("every capture target, then none", () => {
  test("chrome and raycast install, hotkey and finder write nothing, and uninstalling all four leaves nothing of ours", async () => {
    for (const t of ["chrome", "raycast", "finder", "hotkey"]) expect((await run(["install", t, "--home", sb.fakeHome])).code).toBe(0);
    expect(files(sb.fakeHome).length).toBe(2);
    expect(files(sb.fakeHome).some((f) => /Services|LaunchAgents|Applications/.test(f))).toBe(false);
    plantLegacyAgent();
    plantLegacyWorkflow();
    for (const t of ["chrome", "raycast", "finder", "hotkey"]) expect((await run(["uninstall", t, "--home", sb.fakeHome, "--no-load"])).code).toBe(0);
    expect(existsSync(sb.fakeHome) ? files(sb.fakeHome) : []).toEqual([]);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
  });
});
