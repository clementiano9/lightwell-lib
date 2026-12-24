// @dr T-05, DR-11
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TASTE_DIST } from "../build-helpers.ts";
import { fixture, frameFiles, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

describe("taste doctor", () => {
  test("a clean library exits 0 and the JSON report carries paths, tools and FTS5", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    const r = await taste(sb, ["doctor", "--json"]);
    expect(r.code).toBe(0);
    const rep = r.json();
    expect(rep.ok).toBe(true);
    expect(rep.paths).toEqual({ library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs });
    expect(rep.paths_ok).toBe(true);
    expect(rep.fts5).toBe(true);
    expect(Object.keys(rep.tools)).toEqual(expect.arrayContaining(["magick", "sips", "ffmpeg", "exiftool", "yt-dlp", "lightwell-vision"]));
    expect(rep.library).toMatchObject({ frames: 1, valid: 1, invalid: [] });
    expect(rep.cache).toMatchObject({ exists: true, rows: 1, consistent: true });
    expect((await taste(sb, ["doctor"])).code).toBe(0);
  });

  test("a missing INDEX.md or missing tools are warnings, not failures", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    const r = await taste(sb, ["doctor", "--json"], { env: { PATH: "/nonexistent-bin", TASTE_VISION: "/nonexistent", TASTE_YTDLP: "/nonexistent" } });
    expect(r.code).toBe(0);
    expect(r.json().tools["lightwell-vision"].status).toBe("missing");
    expect(r.json().warnings.join("\n")).toContain("INDEX.md is missing");
    expect(r.json().warnings.join("\n")).toContain("lightwell-vision not found");
  });

  test("a missing claude binary is quiet unless the cloud stage is actually turned on", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    const quiet = await taste(sb, ["doctor", "--json"], { env: { TASTE_CLAUDE_BIN: "/nonexistent" } });
    expect(quiet.json().warnings.join("\n")).not.toContain("claude not found");
    expect(quiet.json().config.cloud).toEqual({ enabled: false, auto: false, model: null, provider: "cli", has_key: false });

    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ cloud: { enabled: true, provider: "cli" } }));
    const loud = await taste(sb, ["doctor", "--json"], { env: { TASTE_CLAUDE_BIN: "/nonexistent" } });
    expect(loud.json().warnings.join("\n")).toContain("claude not found");
    expect(loud.json().config.cloud).toEqual({ enabled: true, auto: false, model: null, provider: "cli", has_key: false });
  });

  test("with a warning above, the last line points at it instead of saying all good", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    const warned = await taste(sb, ["doctor"], { env: { PATH: "/nonexistent-bin", TASTE_VISION: "/nonexistent", TASTE_YTDLP: "/nonexistent" } });
    expect(warned.code).toBe(0);
    const lines = warned.stdout.trimEnd().split("\n");
    expect(lines.some((l) => l.startsWith("warning  "))).toBe(true);
    expect(lines.at(-1)).toBe("look at the warning above");
    expect(warned.stdout).not.toContain("all good");
  });

  test("a corrupted frame is named on exactly one line and exits 6", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    const f = join(sb.home, "frames", frameFiles(sb)[0]!);
    writeFileSync(f, "---\nlightwell: x\n---\n");
    const r = await taste(sb, ["doctor"]);
    expect(r.code).toBe(6);
    const hits = r.stdout.split("\n").filter((l) => l.includes(frameFiles(sb)[0]!));
    expect(hits.length).toBe(1);
    expect(hits[0]).toContain("lightwell: expected 1");
    expect(hits[0]).toContain("uid: required");
    const j = await taste(sb, ["doctor", "--json"]);
    expect(j.code).toBe(6);
    expect(j.json().library.invalid[0].issues.map((i: any) => i.path)).toEqual(expect.arrayContaining(["lightwell", "uid", "title", "type"]));
  });

  test("unparseable files and duplicate uids are reported too", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    const a = join(sb.home, "frames", frameFiles(sb)[0]!);
    copyFileSync(a, join(sb.home, "frames", "copy-of-night.md"));
    writeFileSync(join(sb.home, "frames", "plain.md"), "no frontmatter at all");
    const r = await taste(sb, ["doctor", "--json"]);
    expect(r.code).toBe(6);
    const bad = r.json().library.invalid.map((i: any) => i.file).sort();
    expect(bad).toEqual(["frames/copy-of-night.md", "frames/plain.md"].sort());
  });

  test("missing asset files are a warning", async () => {
    const a = (await taste(sb, ["add", fixture("night.png"), "--json"])).json();
    rmSync(join(sb.home, "assets", a.id), { recursive: true });
    const r = await taste(sb, ["doctor", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().warnings.join("\n")).toContain("asset file(s)");
  });

  test("a cache inside the library is an error", async () => {
    const r = await taste(sb, ["doctor", "--json"], { env: { TASTE_CACHE: join(sb.home, ".cache") } });
    expect(r.code).toBe(1);
    expect(r.json().paths_ok).toBe(false);
  });

  test("token mode is checked when a token exists", async () => {
    writeFileSync(join(sb.state, "token"), "abc");
    chmodSync(join(sb.state, "token"), 0o644);
    const bad = (await taste(sb, ["doctor", "--json"])).json();
    expect(bad.token).toEqual({ exists: true, mode: "644", ok: false });
    chmodSync(join(sb.state, "token"), 0o600);
    expect((await taste(sb, ["doctor", "--json"])).json().token.ok).toBe(true);
  });

  test("an unreadable config.json falls back to defaults with a warning", async () => {
    writeFileSync(join(sb.state, "config.json"), "{nope");
    const r = await taste(sb, ["doctor", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().config.valid).toBe(false);
  });

  test("doctor on an empty sandbox creates nothing; --fix rebuilds INDEX.md and PATCH.md", async () => {
    const r = await taste(sb, ["doctor"]);
    expect(r.code).toBe(0);
    expect(existsSync(join(sb.cache, "index.sqlite"))).toBe(false);
    await taste(sb, ["add", "--text", "a thing"]);
    expect(existsSync(join(sb.home, "INDEX.md"))).toBe(false);
    const fixed = await taste(sb, ["doctor", "--fix", "--json"]);
    expect(fixed.json().fixed).toEqual(["rebuilt the cache, INDEX.md and PATCH.md"]);
    expect(readFileSync(join(sb.home, "INDEX.md"), "utf8")).toContain("a thing");
    expect(existsSync(join(sb.home, "PATCH.md"))).toBe(true);
    const after = (await taste(sb, ["doctor", "--json"])).json();
    expect(after.index_md).toBe("ok");
    expect(after.warnings).toEqual(expect.not.arrayContaining([expect.stringContaining("INDEX.md")]));
  });
});

describe("taste doctor: setup checks", () => {
  let scratch: string;
  beforeEach(() => void (scratch = mkdtempSync(join(tmpdir(), "lw-doctor-"))));
  afterEach(() => rmSync(scratch, { recursive: true, force: true }));

  const doctor = async (env: Record<string, string> = {}, extra: string[] = []) => (await taste(sb, ["doctor", "--json", ...extra], { env })).json();
  const event = (e: string, data: Record<string, unknown>, ageMs = 0) => {
    mkdirSync(sb.state, { recursive: true });
    appendFileSync(join(sb.state, "events.jsonl"), JSON.stringify({ t: new Date(Date.now() - ageMs).toISOString(), e, ...data }) + "\n");
  };

  test("the report carries screenshots, capture, chrome, signing and local_bin", async () => {
    const rep = await doctor();
    for (const k of ["screenshots", "capture", "chrome", "signing", "local_bin"]) expect(rep).toHaveProperty(k);
    expect(rep.screenshots.status).toBe("unchecked");
    expect(rep.chrome.status).toBe("unchecked");
  });

  test("a screenshot folder inside the library is a warning, one outside is not", async () => {
    const bin = join(scratch, "bin");
    mkdirSync(bin);
    const fake = (location: string) => {
      writeFileSync(join(bin, "defaults"), `#!/bin/sh\necho '${location}'\n`);
      chmodSync(join(bin, "defaults"), 0o755);
      return { PATH: `${bin}:${process.env.PATH}`, TASTE_DEFAULTS_DOMAIN: "com.lightwell.test.doctor" };
    };
    const inside = await doctor(fake(join(sb.home, "inbox")));
    expect(inside.screenshots).toMatchObject({ status: "warn", location: join(sb.home, "inbox") });
    expect(inside.warnings.join("\n")).toContain("screenshots:");
    const outside = await doctor(fake("/tmp/elsewhere"));
    expect(outside.screenshots.status).toBe("ok");
    expect(outside.warnings.join("\n")).not.toContain("screenshots:");
  });

  test("a capture_blocked event in the last 24 h is a warning that names Screen Recording; an older one is not", async () => {
    event("capture_blocked", { via: "hotkey" }, 3 * 86_400_000);
    expect((await doctor()).capture).toMatchObject({ status: "ok", blocked_24h: 0 });
    event("capture_blocked", { via: "hotkey" }, 60_000);
    const rep = await doctor();
    expect(rep.capture).toMatchObject({ status: "blocked", blocked_24h: 1 });
    expect(rep.warnings.join("\n")).toContain("allow Lightwell in Screen Recording");
    const text = (await taste(sb, ["doctor"])).stdout;
    expect(text).toMatch(/^capture {2}blocked/m);
  });

  test("chrome reads not installed, then host installed with no keep yet, then ok after an extension capture", async () => {
    const home = ["--home", sb.fakeHome];
    expect((await doctor({}, home)).chrome.status).toBe("not-installed");
    expect((await taste(sb, ["install", "chrome", "--bin", TASTE_DIST, "--home", sb.fakeHome])).code).toBe(0);
    const waiting = (await doctor({}, home)).chrome;
    expect(waiting).toEqual({ status: "no-keep-yet", detail: "host installed, no keep yet" });
    event("capture", { via: "hotkey" });
    expect((await doctor({}, home)).chrome.status).toBe("no-keep-yet");
    event("capture", { via: "extension" });
    expect((await doctor({}, home)).chrome.status).toBe("ok");
  });

  test("an ad-hoc signed Lightwell.app is a signing warning", async () => {
    const app = join(scratch, "Lightwell.app");
    mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
    const exe = join(app, "Contents/MacOS/Lightwell");
    copyFileSync("/usr/bin/true", exe);
    Bun.spawnSync(["codesign", "--force", "--sign", "-", exe], { stdout: "ignore", stderr: "ignore" });
    const rep = await doctor({ LIGHTWELL_APP: app });
    const agent = rep.signing.items.find((i: any) => i.name === "app");
    expect(agent).toMatchObject({ signature: "adhoc", authority: null });
    expect(rep.signing.status).toBe("adhoc");
    expect(rep.warnings.join("\n")).toContain("signing:");
    expect(rep.warnings.join("\n")).toContain("ad-hoc signed");
  });

  test("when ~/.local/bin/taste exists but its folder is not on PATH, doctor prints the export line and edits nothing", async () => {
    mkdirSync(join(sb.fakeHome, ".local/bin"), { recursive: true });
    writeFileSync(join(sb.fakeHome, ".local/bin/taste"), "#!/bin/sh\n");
    const home = ["--home", sb.fakeHome];
    const missing = await doctor({}, home);
    expect(missing.local_bin).toMatchObject({ shim: true, on_path: false, hint: 'export PATH="$HOME/.local/bin:$PATH"' });
    const text = (await taste(sb, ["doctor", ...home])).stdout;
    expect(text).toContain('export PATH="$HOME/.local/bin:$PATH"');
    expect(existsSync(join(sb.fakeHome, ".zshrc"))).toBe(false);
    const there = await doctor({ PATH: `${join(sb.fakeHome, ".local/bin")}:${process.env.PATH}` }, home);
    expect(there.local_bin).toMatchObject({ on_path: true, hint: null });
  });

  test("doctor lists every watched phone folder, one line each, and keeps phone_inbox as the first", async () => {
    const a = join(scratch, "inbox-a");
    const b = join(scratch, "inbox-b");
    mkdirSync(a);
    const rep = await doctor({ TASTE_PHONE_INBOX: `${a}:${b}` });
    expect(rep.phone_folders.map((f: any) => [f.path, f.status])).toEqual([[a, "ok"], [b, "missing"]]);
    expect(rep.phone_inbox).toEqual(rep.phone_folders[0]);
    const text = (await taste(sb, ["doctor"], { env: { TASTE_PHONE_INBOX: `${a}:${b}` } })).stdout;
    expect(text.split("\n").filter((l) => l.startsWith("phone "))).toHaveLength(2);
  });
});
