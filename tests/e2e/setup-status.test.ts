import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSetupStatus } from "../../src/cli/commands/setup.ts";
import { compareVersions, versionFromPath } from "../../src/install/detect.ts";
import { defaultCacheDir, defaultStateDir } from "../../src/core/paths.ts";
import { TASTE_DIST } from "../build-helpers.ts";
import { FAKE_BIN, copyFixtureHome, runInstall, tree } from "../harness-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
let scratch: string;
let bin: string;
beforeEach(() => {
  sb = sandbox();
  scratch = mkdtempSync(join(tmpdir(), "lw-setup-"));
  bin = join(scratch, "bin");
  mkdirSync(bin);
});
afterEach(() => {
  sb.cleanup();
  rmSync(scratch, { recursive: true, force: true });
});

const script = (file: string, body = "exit 0"): string => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
};

// A claude stub installed the native way (the version is a folder name) and a codex stub installed the npm way (the version is in package.json).
function stubClaude(version = "2.1.100"): void {
  symlinkSync(script(join(scratch, "claude-share", "versions", version)), join(bin, "claude"));
}
function stubCodex(version: string): void {
  const pkg = join(scratch, "lib", "node_modules", "@openai", "codex");
  mkdirSync(join(pkg, "bin"), { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@openai/codex", version }));
  symlinkSync(script(join(pkg, "bin", "codex.js")), join(bin, "codex"));
}

const PATH = () => `${bin}:/usr/bin:/bin`;
const visionStub = (json: string) => script(join(scratch, "vision"), `echo '${json}'`);

const status = async (extraEnv: Record<string, string> = {}, extra: string[] = ["--home", sb.fakeHome]) => {
  const r = await taste(sb, ["setup", "status", "--json", ...extra], { env: { PATH: PATH(), ...(extraEnv.TASTE_VISION ? {} : { TASTE_VISION: visionStub('{"available":true,"model_installed":true}') }), ...extraEnv } });
  expect(r.code).toBe(0);
  return r.json<any>();
};
const row = (s: any, id: string) => s.rows.find((r: any) => r.id === id);

describe("taste setup status --json", () => {
  test("one row per item in a fixed order, every row has id, state, label and detail", async () => {
    stubClaude();
    stubCodex("0.56.0");
    const s = await status();
    expect(s.schema).toBe(1);
    expect(s.home).toBe(sb.fakeHome);
    expect(s.rows.map((r: any) => r.id)).toEqual(["screen_recording", "background_item", "phone_inbox", "chrome_host", "chrome_seen", "speech", "shim", "claude", "codex", "gemini", "cursor"]);
    for (const r of s.rows) {
      expect(["ok", "todo", "warn", "unavailable", "unknown_from_cli"]).toContain(r.state);
      expect(r.label.length).toBeGreaterThan(0);
      expect(r.detail.length).toBeGreaterThan(0);
      expect(`${r.label} ${r.detail}`).not.toMatch(new RegExp(`[${String.fromCharCode(0x2014, 0x2013)}]`));
    }
    expect(row(s, "screen_recording")).toMatchObject({ state: "unknown_from_cli", action: { kind: "app", target: "request_screen_recording" } });
    expect(row(s, "background_item").state).toBe("unknown_from_cli");
  });

  test("detects the fake claude and codex stubs without running them, and codex 0.56.0 has no hooks", async () => {
    stubClaude("2.1.100");
    stubCodex("0.56.0");
    // A stub that fails if it is ever run.
    const marker = join(scratch, "ran");
    script(join(scratch, "claude-share", "versions", "2.1.100"), `touch '${marker}'`);
    script(join(scratch, "lib", "node_modules", "@openai", "codex", "bin", "codex.js"), `touch '${marker}'`);
    const s = await status();
    expect(row(s, "claude")).toMatchObject({ state: "todo", detected: true, version: "2.1.100", installed: false, verified: false, hooks_supported: true, action: { kind: "cli", args: ["install", "claude"] } });
    expect(row(s, "codex")).toMatchObject({ state: "todo", detected: true, version: "0.56.0", installed: false, verified: false, hooks_supported: false });
    expect(row(s, "codex").detail).toContain("0.116.0");
    expect(row(s, "gemini")).toMatchObject({ state: "unavailable", detected: false, version: null, hooks_supported: null });
    expect(row(s, "cursor")).toMatchObject({ state: "unavailable", detected: false });
    expect(existsSync(marker)).toBe(false);
  });

  test("a newer codex has hooks; an unknown version is null; Cursor.app is read from its plist", async () => {
    stubCodex("0.120.1");
    expect(row(await status(), "codex")).toMatchObject({ version: "0.120.1", hooks_supported: true });
    rmSync(join(bin, "codex"));
    script(join(bin, "codex"));
    expect(row(await status(), "codex")).toMatchObject({ detected: true, version: null, hooks_supported: null });
    const app = join(sb.fakeHome, "Applications", "Cursor.app", "Contents");
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, "Info.plist"), "<plist><dict><key>CFBundleShortVersionString</key><string>1.7.3</string></dict></plist>");
    expect(row(await status(), "cursor")).toMatchObject({ detected: true, version: "1.7.3", state: "todo" });
  });

  test("version helpers", () => {
    expect(compareVersions("0.116.0", "0.116.0")).toBe(0);
    expect(compareVersions("0.56.0", "0.116.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0", "0.116.0")).toBeGreaterThan(0);
    expect(versionFromPath("/nonexistent/Caskroom/codex/0.56.0/codex-aarch64-apple-darwin")).toBe("0.56.0");
    expect(versionFromPath("/nonexistent/bin/codex")).toBeNull();
  });

  test("setup status writes nothing: the fake home, state, library and cache are unchanged", async () => {
    stubClaude();
    stubCodex("0.56.0");
    copyFixtureHome(sb);
    const before = [tree(sb.fakeHome), tree(sb.state), tree(sb.home), tree(sb.cache)];
    await status();
    await taste(sb, ["setup", "status", "--home", sb.fakeHome], { env: { PATH: PATH(), TASTE_VISION: "/nonexistent" } });
    expect([tree(sb.fakeHome), tree(sb.state), tree(sb.home), tree(sb.cache)]).toEqual(before);
  });

  test("after install claude and install codex the rows become installed; codex 0.56.0 warns, a newer one asks for trust", async () => {
    stubClaude();
    stubCodex("0.56.0");
    expect((await runInstall(sb, "claude", ["--mcp-mode", "direct"])).code).toBe(0);
    expect((await runInstall(sb, "codex")).code).toBe(0);
    const old = await status();
    expect(row(old, "claude")).toMatchObject({ state: "ok", installed: true, verified: true, integration: "installed" });
    expect(row(old, "codex")).toMatchObject({ state: "warn", installed: true, verified: false, hooks_supported: false });
    expect(row(old, "codex").detail).toContain("trust the hooks in /hooks");
    rmSync(join(scratch, "lib"), { recursive: true });
    rmSync(join(bin, "codex"));
    stubCodex("0.130.0");
    const fresh = row(await status(), "codex");
    expect(fresh).toMatchObject({ state: "ok", installed: true, hooks_supported: true });
    expect(fresh.detail).toContain("/hooks");
  });

  test("a half-installed tool is a warn with a repair action", async () => {
    stubClaude();
    expect((await runInstall(sb, "claude", ["--mcp-mode", "direct"])).code).toBe(0);
    rmSync(join(sb.fakeHome, ".claude", "settings.json"));
    const r = row(await status(), "claude");
    expect(r).toMatchObject({ state: "warn", integration: "partial", action: { label: "Repair", args: ["install", "claude"] } });
  });

  test("a tool that is set up but missing from this Mac is a warn, not unavailable", async () => {
    stubClaude();
    expect((await runInstall(sb, "claude", ["--mcp-mode", "direct"])).code).toBe(0);
    rmSync(join(bin, "claude"));
    expect(row(await status(), "claude")).toMatchObject({ state: "warn", detected: false, installed: true });
  });

  test("chrome: host todo, then ok with the extension step pending, then ok after an extension keep", async () => {
    const first = await status();
    expect(row(first, "chrome_host")).toMatchObject({ state: "todo", action: { kind: "cli", args: ["install", "chrome"] } });
    expect(row(first, "chrome_seen")).toMatchObject({ state: "unavailable", extensions_url: "chrome://extensions" });
    expect((await taste(sb, ["install", "chrome", "--bin", TASTE_DIST, "--home", sb.fakeHome])).code).toBe(0);
    const host = await status();
    expect(row(host, "chrome_host").state).toBe("ok");
    expect(row(host, "chrome_seen")).toMatchObject({ state: "todo" });
    expect(row(host, "chrome_seen").detail).toContain("Load unpacked");
    appendFileSync(join(sb.state, "events.jsonl"), JSON.stringify({ t: new Date().toISOString(), e: "capture", via: "extension" }) + "\n");
    expect(row(await status(), "chrome_seen").state).toBe("ok");
  });

  test("shim: missing is a todo, installed is ok and reports the PATH hint without editing anything", async () => {
    expect(row(await status(), "shim")).toMatchObject({ state: "todo", action: { kind: "cli", args: ["install", "shim"] } });
    expect((await taste(sb, ["install", "shim", "--target", FAKE_BIN, "--home", sb.fakeHome])).code).toBe(0);
    const ok = row(await status(), "shim");
    expect(ok).toMatchObject({ state: "ok", on_path: false, hint: 'export PATH="$HOME/.local/bin:$PATH"', target: FAKE_BIN });
    expect(ok.action).toBeUndefined();
    expect(existsSync(join(sb.fakeHome, ".zshrc"))).toBe(false);
    writeFileSync(join(sb.fakeHome, ".local", "bin", "taste"), readFileSync(join(sb.fakeHome, ".local", "bin", "taste"), "utf8").replace(FAKE_BIN, join(scratch, "gone")), { mode: 0o755 });
    expect(row(await status(), "shim")).toMatchObject({ state: "warn", action: { label: "Repair" } });
  });

  test("speech: model missing is a todo with the download command; no helper is unavailable", async () => {
    const todo = row(await status({ TASTE_VISION: visionStub('{"available":true,"model_installed":false}') }), "speech");
    expect(todo).toMatchObject({ state: "todo", action: { kind: "cli", args: ["doctor", "--install-speech"] } });
    expect(row(await status({ TASTE_VISION: "/nonexistent" }), "speech").state).toBe("unavailable");
  });

  test("a sandboxed run without --home leaves the real home alone and says so", async () => {
    stubClaude();
    const s = await status({}, []);
    for (const id of ["chrome_host", "shim", "claude", "codex", "gemini", "cursor"]) expect(row(s, id).state).toBe("unavailable");
    expect(row(s, "chrome_host").detail).toContain("--home");
    expect(row(s, "phone_inbox")).toMatchObject({ state: "unavailable", folders: [{ path: null, source: "isolated" }] });
  });

  test("detection also probes the usual tool folders when PATH is the minimal LaunchServices one", async () => {
    const minimal = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
    expect(row(await status(minimal), "claude").detected).toBe(false);
    mkdirSync(join(sb.fakeHome, ".claude", "local"), { recursive: true });
    symlinkSync(script(join(scratch, "pkg", "claude")), join(sb.fakeHome, ".claude", "local", "claude"));
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    script(join(sb.fakeHome, ".local", "bin", "gemini"));
    const sys = join(scratch, "usr-local-bin");
    script(join(sys, "codex"));
    const s = await status({ ...minimal, LIGHTWELL_TOOL_DIRS: sys });
    expect(row(s, "claude")).toMatchObject({ detected: true, path: join(sb.fakeHome, ".claude", "local", "claude") });
    expect(row(s, "gemini")).toMatchObject({ detected: true, path: join(sb.fakeHome, ".local", "bin", "gemini") });
    expect(row(s, "codex")).toMatchObject({ detected: true, path: join(sys, "codex") });
  });

  test("the shim row keeps commands out of its sentence", async () => {
    for (const r of [row(await status(), "shim")]) expect(r.detail).toMatch(/^[A-Z].*\.$/);
    expect((await taste(sb, ["install", "shim", "--target", FAKE_BIN, "--home", sb.fakeHome])).code).toBe(0);
    const ok = row(await status(), "shim");
    expect(ok.detail).toMatch(/^[A-Z].*\.$/);
    expect(ok.detail).not.toContain("export PATH");
    expect(ok.hint).toBe('export PATH="$HOME/.local/bin:$PATH"');
  });

  test("wrong usage exits 2", async () => {
    expect((await taste(sb, ["setup"])).code).toBe(2);
    expect((await taste(sb, ["setup", "nope"])).code).toBe(2);
  });

  test("the plain output is one line per row", async () => {
    const r = await taste(sb, ["setup", "status", "--home", sb.fakeHome], { env: { PATH: PATH(), TASTE_VISION: "/nonexistent" } });
    expect(r.code).toBe(0);
    expect(r.stdout.trimEnd().split("\n")).toHaveLength(11);
  });
});

describe("taste setup shortcut-url", () => {
  const url = "https://www.icloud.com/shortcuts/0123abcd";
  const cfg = () => JSON.parse(readFileSync(join(sb.state, "config.json"), "utf8"));
  const set = (...a: string[]) => taste(sb, ["setup", "shortcut-url", ...a]);

  test("saves the link under phone.shortcut_url, keeps other keys, prints it, and status reads it", async () => {
    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ port: 5000, phone: { other: 1 } }));
    const r = await set(` ${url} `);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe(url);
    expect(cfg()).toEqual({ port: 5000, phone: { other: 1, shortcut_url: url } });
    expect((await set(url, "--json")).json<any>()).toEqual({ shortcut_url: url });
    expect(row(await status(), "phone_inbox").shortcut_url).toBe(url);
  });

  test("creates config.json when there is none, and --clear removes the link", async () => {
    expect((await set(url)).code).toBe(0);
    expect(cfg()).toEqual({ phone: { shortcut_url: url } });
    const cleared = await set("--clear", "--json");
    expect(cleared.code).toBe(0);
    expect(cleared.json<any>()).toEqual({ shortcut_url: null });
    expect(cfg().phone.shortcut_url).toBeNull();
    expect(row(await status(), "phone_inbox").shortcut_url).toBeNull();
  });

  test.each(["http://www.icloud.com/shortcuts/abc", "https://icloud.com/shortcuts/abc", "https://www.icloud.com/other/abc", "https://www.icloud.com/shortcuts/", "https://evil.example/www.icloud.com/shortcuts/abc", "https://user@www.icloud.com/shortcuts/abc", "javascript:alert(1)", "not a url"])("rejects %s with exit 6 and writes nothing", async (bad) => {
    const r = await set(bad);
    expect(r.code).toBe(6);
    expect(r.stderr).toContain("https://www.icloud.com/shortcuts/");
    expect(existsSync(join(sb.state, "config.json"))).toBe(false);
  });

  test("usage mistakes exit 2 and a damaged config.json is left alone", async () => {
    expect((await set()).code).toBe(2);
    expect((await set(url, "--clear")).code).toBe(2);
    writeFileSync(join(sb.state, "config.json"), "{nope");
    const r = await set(url);
    expect(r.code).toBe(6);
    expect(readFileSync(join(sb.state, "config.json"), "utf8")).toBe("{nope");
  });
});

describe("setup status: phone inbox", () => {
  // In-process with a fake home and no TASTE_* variables, so the default (non-isolated) folder list is used without touching iCloud.
  const paths = () => ({ library: join(sb.fakeHome, "Taste"), state: defaultStateDir(sb.fakeHome), cache: defaultCacheDir(sb.fakeHome), logs: join(sb.fakeHome, "logs") });
  const env = () => ({ PATH: PATH(), TASTE_VISION: "/nonexistent" });
  const icloud = () => join(sb.fakeHome, "Library", "Mobile Documents", "com~apple~CloudDocs", "Lightwell Inbox");
  const shortcuts = () => join(sb.fakeHome, "Library", "Mobile Documents", "iCloud~is~workflow~my~workflows", "Documents", "Lightwell Inbox");

  test("both watched folders are listed, and the row is todo until one exists", async () => {
    const s = await buildSetupStatus(paths(), { home: sb.fakeHome, env: env() });
    const r = s.rows.find((x) => x.id === "phone_inbox")!;
    expect((r.folders as any[]).map((f) => f.path)).toEqual([icloud(), shortcuts()]);
    expect(r.state).toBe("todo");
    expect(r.action).toBeUndefined();
  });

  test("a watched folder with nothing received is a todo; a phone keep makes it ok", async () => {
    mkdirSync(paths().state, { recursive: true });
    writeFileSync(join(paths().state, "config.json"), JSON.stringify({ phone: { shortcut_url: "https://www.icloud.com/shortcuts/abc" } }));
    const none = (await buildSetupStatus(paths(), { home: sb.fakeHome, env: env() })).rows.find((x) => x.id === "phone_inbox")!;
    expect(none.action).toEqual({ kind: "open", label: "Get the Shortcut", target: "https://www.icloud.com/shortcuts/abc" });
    mkdirSync(shortcuts(), { recursive: true });
    writeFileSync(join(shortcuts(), "a.png"), "x");
    const waiting = (await buildSetupStatus(paths(), { home: sb.fakeHome, env: env() })).rows.find((x) => x.id === "phone_inbox")!;
    expect(waiting).toMatchObject({ state: "todo", detail: "Share one thing from your phone to finish.", received: false });
    expect((waiting.folders as any[]).map((f) => [f.status, f.waiting])).toEqual([["missing", null], ["ok", 1]]);
    appendFileSync(join(paths().state, "events.jsonl"), JSON.stringify({ t: new Date().toISOString(), e: "capture", via: "hotkey" }) + "\n");
    expect((await buildSetupStatus(paths(), { home: sb.fakeHome, env: env() })).rows.find((x) => x.id === "phone_inbox")!.state).toBe("todo");
    appendFileSync(join(paths().state, "events.jsonl"), JSON.stringify({ t: new Date().toISOString(), e: "capture", via: "phone" }) + "\n");
    const ok = (await buildSetupStatus(paths(), { home: sb.fakeHome, env: env() })).rows.find((x) => x.id === "phone_inbox")!;
    expect(ok).toMatchObject({ state: "ok", received: true });
  });

  test("a frame with captured_via phone in the cache also counts, read-only", async () => {
    mkdirSync(icloud(), { recursive: true });
    const p = paths();
    const { Database } = await import("bun:sqlite");
    mkdirSync(p.cache, { recursive: true });
    const db = new Database(join(p.cache, "index.sqlite"));
    db.run("CREATE TABLE frames (uid TEXT, captured_via TEXT)");
    db.run("INSERT INTO frames VALUES ('a', 'phone')");
    db.close();
    const before = tree(p.cache);
    const r = (await buildSetupStatus(p, { home: sb.fakeHome, env: env() })).rows.find((x) => x.id === "phone_inbox")!;
    expect(r).toMatchObject({ state: "ok", received: true });
    expect(tree(p.cache)).toEqual(before);
  });

  test("a hand-edited link that is not an iCloud Shortcut link reads as null and the row says so", async () => {
    mkdirSync(paths().state, { recursive: true });
    mkdirSync(shortcuts(), { recursive: true });
    for (const bad of ["https://example.com/shortcuts/abc", "http://www.icloud.com/shortcuts/abc"]) {
      writeFileSync(join(paths().state, "config.json"), JSON.stringify({ phone: { shortcut_url: bad } }));
      const r = (await buildSetupStatus(paths(), { home: sb.fakeHome, env: env() })).rows.find((x) => x.id === "phone_inbox")!;
      expect(r).toMatchObject({ state: "todo", shortcut_url: null, shortcut_url_invalid: true });
      expect(r.action).toBeUndefined();
      expect(r.detail).toContain("The saved Shortcut link is not an iCloud Shortcut link.");
    }
    writeFileSync(join(paths().state, "config.json"), JSON.stringify({ phone: { shortcut_url: "https://www.icloud.com/shortcuts/abc" } }));
    const good = (await buildSetupStatus(paths(), { home: sb.fakeHome, env: env() })).rows.find((x) => x.id === "phone_inbox")!;
    expect(good).toMatchObject({ shortcut_url: "https://www.icloud.com/shortcuts/abc", shortcut_url_invalid: false });
    expect(good.detail).not.toContain("not an iCloud");
  });

  test("an unreadable folder is a warn", async () => {
    mkdirSync(icloud(), { recursive: true });
    chmodSync(icloud(), 0o000);
    try {
      const r = (await buildSetupStatus(paths(), { home: sb.fakeHome, env: env() })).rows.find((x) => x.id === "phone_inbox")!;
      expect(r.state).toBe("warn");
    } finally {
      chmodSync(icloud(), 0o700);
    }
  });
});

describe("install <tool> --dry-run --json", () => {
  test("returns files: [{path, diff}] and writes nothing", async () => {
    copyFixtureHome(sb);
    stubClaude();
    const before = tree(sb.fakeHome);
    const r = await runInstall(sb, "claude", ["--dry-run", "--json"], { PATH: PATH() });
    expect(r.code).toBe(0);
    const rep = r.json<any>();
    expect(rep.dry_run).toBe(true);
    expect(rep.files.length).toBeGreaterThanOrEqual(3);
    const changed = rep.changes.filter((c: any) => c.action !== "unchanged").map((c: any) => c.file);
    expect(rep.files.map((f: any) => f.path)).toEqual(changed);
    for (const f of rep.files.filter((x: any) => x.path !== join(sb.fakeHome, ".claude.json"))) {
      expect(f.diff.startsWith("--- ")).toBe(true);
      expect(f.diff).toContain(`\n+++ ${f.path}\n`);
      expect(f.diff.match(/^\+\+\+ /gm)).toHaveLength(1);
      expect(f.diff).toMatch(/^\+[^+]/m);
    }
    expect(tree(sb.fakeHome)).toEqual(before);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
  });

  test("claude mcp add shows up as a files entry for .claude.json with one pseudo-diff line", async () => {
    stubClaude();
    const rep = (await runInstall(sb, "claude", ["--dry-run", "--json"], { PATH: PATH() })).json<any>();
    const entry = rep.files.find((f: any) => f.path === join(sb.fakeHome, ".claude.json"));
    expect(entry).toBeDefined();
    expect(entry.diff.trimEnd().split("\n")).toHaveLength(1);
    expect(entry.diff).toMatch(/^\+ mcpServers\.lightwell \(added by running: .*claude mcp add --scope user lightwell/);
    const un = (await taste(sb, ["uninstall", "claude", "--home", sb.fakeHome, "--dry-run", "--json"], { env: { PATH: PATH() } })).json<any>();
    expect(un.files ?? []).toEqual(expect.not.arrayContaining([expect.objectContaining({ diff: expect.stringContaining("added by") })]));
  });

  test("a file that does not exist yet diffs from /dev/null; install all adds files per item and in total", async () => {
    const one = (await runInstall(sb, "gemini", ["--dry-run", "--json"])).json<any>();
    expect(one.files.every((f: any) => f.diff.startsWith("--- /dev/null\n"))).toBe(true);
    const all = (await runInstall(sb, "all", ["--dry-run", "--json"])).json<any>();
    expect(all.items.every((i: any) => Array.isArray(i.files))).toBe(true);
    expect(all.files.length).toBe(all.items.reduce((n: number, i: any) => n + i.files.length, 0));
    expect(all.files.map((f: any) => f.path)).toEqual(expect.arrayContaining([join(sb.fakeHome, ".claude", "settings.json"), join(sb.fakeHome, ".codex", "hooks.json")]));
    expect(tree(sb.fakeHome)).toEqual({});
  });

  test("a real install carries no files key", async () => {
    expect((await runInstall(sb, "gemini", ["--json"])).json<any>().files).toBeUndefined();
  });
});
