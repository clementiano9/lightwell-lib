// @dr DR-27, DR-29
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const FIXTURE_HOME = join(ROOT, "tests", "fixtures", "home");
const settingsOf = (home = sb.fakeHome) => join(home, ".claude", "settings.json");
const claudeJsonOf = (home = sb.fakeHome) => join(home, ".claude.json");
const claudeMdOf = (home = sb.fakeHome) => join(home, ".claude", "CLAUDE.md");
const skillOf = (home = sb.fakeHome) => join(home, ".claude", "skills", "lightwell", "SKILL.md");
const readJson = (file: string): any => JSON.parse(readFileSync(file, "utf8"));
const FAKE_BIN = join(ROOT, "tests", "fixtures", "bin", "fake-yt-dlp");

// What `jq -S .` would print: keys sorted at every level.
const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const canon = (file: string) => JSON.stringify(sorted(readJson(file)), null, 2);

const plain = (args: string[] = [], env: Record<string, string> = {}) => taste(sb, ["install", "claude", "--home", sb.fakeHome, "--mcp-mode", "direct", "--bin", FAKE_BIN, ...args], { env });
// The merge rules are exercised with both hooks, so these installs opt in to the per-prompt one.
const install = (args: string[] = [], env: Record<string, string> = {}) => plain(["--every-prompt", ...args], env);
const uninstall = (args: string[] = [], env: Record<string, string> = {}) => taste(sb, ["uninstall", "claude", "--home", sb.fakeHome, ...args], { env });
const ours = (file: string, event: string) => readJson(file).hooks[event].flatMap((g: any) => g.hooks).filter((h: any) => / hook claude-/.test(h.command));

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[p] = `${statSync(p).mtimeMs}:${statSync(p).size}`;
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

describe("taste install claude", () => {
  test("merges two hooks, the MCP server and the skill without touching foreign entries; running it twice changes nothing", async () => {
    cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
    const before = canon(settingsOf());
    const first = await install();
    expect(first.code).toBe(0);
    const afterFirst = readFileSync(settingsOf(), "utf8");
    const again = await install();
    expect(again.code).toBe(0);
    expect(readFileSync(settingsOf(), "utf8")).toBe(afterFirst);

    expect(ours(settingsOf(), "UserPromptSubmit")).toHaveLength(1);
    expect(ours(settingsOf(), "SessionStart")).toHaveLength(1);
    expect(ours(settingsOf(), "UserPromptSubmit")[0]).toEqual({ type: "command", command: `${FAKE_BIN} hook claude-prompt`, timeout: 5 });
    const session = readJson(settingsOf()).hooks.SessionStart.find((g: any) => g.matcher);
    expect(session.matcher).toBe("startup|resume|clear|compact");
    expect(session.hooks[0].command).toBe(`${FAKE_BIN} hook claude-session`);

    const s = readJson(settingsOf());
    expect(s.env).toEqual({ BASH_DEFAULT_TIMEOUT_MS: "120000", FOO: "bar" });
    expect(s.permissions.deny).toEqual(["Read(./.env)"]);
    expect(s.hooks.Stop).toHaveLength(1);
    expect(s.hooks.UserPromptSubmit[0].hooks.map((h: any) => h.command)).toEqual(["/usr/local/bin/other-tool prompt-hook", "/usr/local/bin/other hook claudette"]);
    expect(s.statusLine.command).toBe("~/bin/statusline.sh");
    expect(readFileSync(settingsOf(), "utf8").startsWith('{\n  "$schema"')).toBe(true);
    expect(readFileSync(settingsOf(), "utf8").endsWith("}\n")).toBe(true);

    expect(readJson(claudeJsonOf()).mcpServers.lightwell).toEqual({ type: "stdio", command: FAKE_BIN, args: ["mcp"] });
    expect(readJson(claudeJsonOf()).mcpServers.memory.command).toBe("npx");
    expect(readJson(claudeJsonOf()).numStartups).toBe(12);

    expect(readFileSync(skillOf(), "utf8")).toBe(readFileSync(join(ROOT, "templates", "skill", "SKILL.md"), "utf8"));
    expect(canon(settingsOf())).not.toBe(before);
  });

  test("the second run reports nothing to do and makes no new backup", async () => {
    cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
    await install();
    const backups = readdirSync(join(sb.state, "backups"));
    const again = (await install(["--json"])).json<any>();
    expect(again.changes.map((c: any) => c.action)).toEqual(["unchanged", "unchanged", "unchanged", "unchanged"]);
    expect(again.backup_dir).toBeNull();
    expect(readdirSync(join(sb.state, "backups"))).toEqual(backups);
  });

  test("uninstall puts every foreign key back: settings.json and .claude.json are equal after `jq -S`, the skill is gone", async () => {
    cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
    const beforeSettings = canon(settingsOf());
    const beforeJson = canon(claudeJsonOf());
    await install();
    await install();
    const un = await uninstall();
    expect(un.code).toBe(0);
    expect(canon(settingsOf())).toBe(beforeSettings);
    expect(canon(claudeJsonOf())).toBe(beforeJson);
    expect(existsSync(skillOf())).toBe(false);
    expect(existsSync(join(sb.fakeHome, ".claude", "skills", "lightwell"))).toBe(false);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
    expect((await uninstall()).code).toBe(0);
    expect(canon(settingsOf())).toBe(beforeSettings);
  });

  test("uninstall also works without the manifest", async () => {
    cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
    const beforeSettings = canon(settingsOf());
    const beforeJson = canon(claudeJsonOf());
    await install();
    Bun.spawnSync(["rm", join(sb.state, "install-manifest.json")]);
    expect((await uninstall()).code).toBe(0);
    expect(canon(settingsOf())).toBe(beforeSettings);
    expect(canon(claudeJsonOf())).toBe(beforeJson);
    expect(existsSync(skillOf())).toBe(false);
  });

  test("into an empty home it creates the files, and uninstall removes them and the folders it made", async () => {
    expect((await install()).code).toBe(0);
    const s = readJson(settingsOf());
    expect(Object.keys(s)).toEqual(["hooks"]);
    expect(Object.keys(s.hooks)).toEqual(["UserPromptSubmit", "SessionStart"]);
    expect(Object.keys(readJson(claudeJsonOf()))).toEqual(["mcpServers"]);
    await install();
    expect((await uninstall()).code).toBe(0);
    expect(readdirSync(sb.fakeHome)).toEqual([]);
  });

  test("a different binary path replaces the entries in place", async () => {
    cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
    await install();
    const other = join(sb.root, "bin dir", "taste");
    mkdirSync(join(sb.root, "bin dir"));
    writeFileSync(other, "#!/bin/sh\n", { mode: 0o755 });
    expect((await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--mcp-mode", "direct", "--bin", other, "--every-prompt"])).code).toBe(0);
    const hooks = ours(settingsOf(), "UserPromptSubmit");
    expect(hooks).toHaveLength(1);
    expect(hooks[0].command).toBe(`'${other}' hook claude-prompt`);
    expect(readJson(claudeJsonOf()).mcpServers.lightwell.command).toBe(other);
    expect(await uninstall().then((r) => r.code)).toBe(0);
    expect(ours(settingsOf(), "UserPromptSubmit")).toHaveLength(0);
  });

  test("our hook inside a group with foreign hooks is updated in place, and uninstall leaves the foreign ones", async () => {
    mkdirSync(join(sb.fakeHome, ".claude"), { recursive: true });
    const seed = { hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "/x/old/taste hook claude-prompt", timeout: 1 }, { type: "command", command: "/x/foreign" }] }] } };
    writeFileSync(settingsOf(), JSON.stringify(seed, null, 2) + "\n");
    await install();
    const groups = readJson(settingsOf()).hooks.UserPromptSubmit;
    expect(groups).toHaveLength(1);
    expect(groups[0].hooks.map((h: any) => h.command)).toEqual([`${FAKE_BIN} hook claude-prompt`, "/x/foreign"]);
    await uninstall();
    expect(readJson(settingsOf()).hooks.UserPromptSubmit[0].hooks).toEqual([{ type: "command", command: "/x/foreign" }]);
  });

  test("every touched file is copied to state/backups first, byte for byte", async () => {
    cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
    const original = readFileSync(settingsOf(), "utf8");
    const originalJson = readFileSync(claudeJsonOf(), "utf8");
    const r = (await install(["--json"])).json<any>();
    expect(r.backup_dir.startsWith(join(sb.state, "backups"))).toBe(true);
    expect(readFileSync(join(r.backup_dir, settingsOf()), "utf8")).toBe(original);
    expect(readFileSync(join(r.backup_dir, claudeJsonOf()), "utf8")).toBe(originalJson);
    const un = (await uninstall(["--json"])).json<any>();
    expect(un.backup_dir).not.toBe(r.backup_dir);
    expect(existsSync(join(un.backup_dir, skillOf()))).toBe(true);
  });

  test("--dry-run prints a unified diff and writes nothing: no file changes, no backup, no manifest", async () => {
    cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
    const before = { home: snapshot(sb.fakeHome), state: snapshot(sb.state) };
    const r = await install(["--dry-run"]);
    expect(r.code).toBe(0);
    expect(r.stdout.split("\n").filter((l) => l.startsWith("+++ ")).length).toBeGreaterThanOrEqual(1);
    expect(r.stdout).toContain("@@");
    expect(r.stdout).toContain('+            "command": "' + FAKE_BIN + ' hook claude-prompt",');
    expect(snapshot(sb.fakeHome)).toEqual(before.home);
    expect(snapshot(sb.state)).toEqual(before.state);

    await install();
    const installed = { home: snapshot(sb.fakeHome), state: snapshot(sb.state) };
    const un = await uninstall(["--dry-run"]);
    expect(un.stdout).toContain("--- ");
    expect(snapshot(sb.fakeHome)).toEqual(installed.home);
    expect(snapshot(sb.state)).toEqual(installed.state);
  });

  test("a settings file that is not valid JSON is refused untouched", async () => {
    mkdirSync(join(sb.fakeHome, ".claude"), { recursive: true });
    writeFileSync(settingsOf(), '{ "hooks": ');
    const r = await install();
    expect(r.code).toBe(6);
    expect(r.stderr).toContain("not valid JSON");
    expect(readFileSync(settingsOf(), "utf8")).toBe('{ "hooks": ');
    expect(existsSync(skillOf())).toBe(false);
    expect(existsSync(join(sb.state, "backups"))).toBe(false);
  });

  test("hooks that is not an object is refused untouched", async () => {
    mkdirSync(join(sb.fakeHome, ".claude"), { recursive: true });
    writeFileSync(settingsOf(), '{"hooks":[1]}');
    const r = await install();
    expect(r.code).toBe(6);
    expect(readFileSync(settingsOf(), "utf8")).toBe('{"hooks":[1]}');
  });

  test("tab indentation, compact files, file modes and symlinks survive", async () => {
    mkdirSync(join(sb.fakeHome, ".claude"), { recursive: true });
    writeFileSync(claudeJsonOf(), '{\n\t"a": 1\n}\n', { mode: 0o600 });
    const real = join(sb.root, "dotfiles-settings.json");
    writeFileSync(real, '{"model":"opus"}');
    symlinkSync(real, settingsOf());
    await install();
    expect(readFileSync(claudeJsonOf(), "utf8").startsWith('{\n\t"a": 1,\n\t"mcpServers"')).toBe(true);
    expect(statSync(claudeJsonOf()).mode & 0o777).toBe(0o600);
    expect(lstatSync(settingsOf()).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf8").startsWith('{"model":"opus","hooks"')).toBe(true);
    expect(readFileSync(real, "utf8").endsWith("\n")).toBe(false);
    await uninstall();
    expect(readFileSync(real, "utf8")).toBe('{"model":"opus"}');
    chmodSync(claudeJsonOf(), 0o600);
  });

  test("--json describes what was done", async () => {
    const r = (await install(["--json"])).json<any>();
    expect(r).toMatchObject({ target: "claude", action: "install", dry_run: false, home: sb.fakeHome, bin: FAKE_BIN, mcp_mode: "direct" });
    expect(r.changes.map((c: any) => `${c.action}:${c.file.replace(sb.fakeHome, "~")}`)).toEqual(["create:~/.claude/settings.json", "create:~/.claude/skills/lightwell/SKILL.md", "create:~/.claude/CLAUDE.md", "create:~/.claude.json"]);
  });

  test("other targets and bad flags", async () => {
    expect((await taste(sb, ["install", "windsurf", "--home", sb.fakeHome])).code).toBe(2);
    expect((await taste(sb, ["install", "nonsense", "--home", sb.fakeHome])).code).toBe(2);
    expect((await taste(sb, ["install"])).code).toBe(2);
    expect((await install(["--mcp-mode", "sideways"])).code).toBe(2);
    expect((await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--bin", "/nonexistent/taste"])).code).toBe(3);
  });

  test("--home names the home folder, not the library", async () => {
    const r = (await install(["--json"])).json<any>();
    expect(r.home).toBe(sb.fakeHome);
    expect(existsSync(join(sb.fakeHome, "frames"))).toBe(false);
  });

  test("a managed block in CLAUDE.md names the tool and the stamp line, keeps the owner's text, is idempotent and goes away on uninstall", async () => {
    mkdirSync(join(sb.fakeHome, ".claude"), { recursive: true });
    const mine = "# My rules\n\nAlways answer in British English.\n";
    writeFileSync(claudeMdOf(), mine);
    expect((await install()).code).toBe(0);
    const once = readFileSync(claudeMdOf(), "utf8");
    expect(once.startsWith(mine + "\n<!-- lightwell:start v1")).toBe(true);
    expect(once.endsWith("<!-- lightwell:end -->\n")).toBe(true);
    expect(once).toContain("search_references");
    expect(once).toContain("Do not ask for bug fixes");
    expect(once).toContain(sb.home);
    expect(once.length).toBeLessThan(900);
    expect(once.split("lightwell:start").length - 1).toBe(1);

    const again = (await install(["--json"])).json<any>();
    expect(again.changes.map((c: any) => c.action)).toEqual(["unchanged", "unchanged", "unchanged", "unchanged"]);
    expect(readFileSync(claudeMdOf(), "utf8")).toBe(once);

    writeFileSync(claudeMdOf(), once.replace("Always answer", "Never ramble. Always answer"));
    expect((await install()).code).toBe(0);
    expect(readFileSync(claudeMdOf(), "utf8")).toContain("Never ramble. Always answer");
    expect(readFileSync(claudeMdOf(), "utf8").split("lightwell:start").length - 1).toBe(1);

    expect((await uninstall()).code).toBe(0);
    expect(readFileSync(claudeMdOf(), "utf8")).toBe(mine.replace("Always answer", "Never ramble. Always answer"));
  });

  test("CLAUDE.md is created when missing and removed again with the folder; and --dry-run writes nothing", async () => {
    const dry = await install(["--dry-run"]);
    expect(dry.stdout).toContain(join(sb.fakeHome, ".claude", "CLAUDE.md"));
    expect(existsSync(claudeMdOf())).toBe(false);
    expect((await install()).code).toBe(0);
    expect(readFileSync(claudeMdOf(), "utf8")).toStartWith("<!-- lightwell:start v1");
    expect((await uninstall()).code).toBe(0);
    expect(existsSync(claudeMdOf())).toBe(false);
    expect(readdirSync(sb.fakeHome)).toEqual([]);
  });

  test("doctor calls an install without the CLAUDE.md block partial and says what is missing", async () => {
    await install();
    const status = async () => (await taste(sb, ["doctor", "--json", "--home", sb.fakeHome])).json<any>().integrations.find((i: any) => i.harness === "claude");
    expect(await status()).toMatchObject({ status: "installed", every_prompt: true, detail: "hooks, skill, mcp, instructions block; every-prompt mode on" });
    writeFileSync(claudeMdOf(), "# mine\n");
    expect(await status()).toMatchObject({ status: "partial", detail: "missing: instructions block; every-prompt mode on" });
  });

  test("CLAUDE_CONFIG_DIR moves settings, skills and .claude.json together", async () => {
    const cfg = join(sb.root, "cfg");
    const r = await taste(sb, ["install", "claude", "--mcp-mode", "direct", "--bin", FAKE_BIN], { env: { CLAUDE_CONFIG_DIR: cfg } });
    expect(r.code).toBe(0);
    expect(existsSync(join(cfg, "settings.json"))).toBe(true);
    expect(existsSync(join(cfg, "skills", "lightwell", "SKILL.md"))).toBe(true);
    expect(existsSync(join(cfg, ".claude.json"))).toBe(true);
    expect(existsSync(join(cfg, "CLAUDE.md"))).toBe(true);
  });
});

describe("the per-prompt hook is opt-in", () => {
  const claudeRow = async () => (await taste(sb, ["doctor", "--json", "--home", sb.fakeHome])).json<any>().integrations.find((i: any) => i.harness === "claude");

  test("a plain install writes the session hook only, stays that way on a re-run, and doctor calls it installed", async () => {
    expect((await plain()).code).toBe(0);
    await plain();
    expect(Object.keys(readJson(settingsOf()).hooks)).toEqual(["SessionStart"]);
    expect(await claudeRow()).toMatchObject({ status: "installed", every_prompt: false, detail: "hooks, skill, mcp, instructions block; every-prompt mode off" });
  });

  test("a plain re-install removes a prompt hook left by an older install and keeps foreign ones", async () => {
    cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
    const before = canon(settingsOf());
    await install();
    const r = await plain(["--json"]);
    expect(r.json<any>().notes.join(" ")).toContain("removed the per-prompt hook");
    expect(ours(settingsOf(), "UserPromptSubmit")).toHaveLength(0);
    expect(ours(settingsOf(), "SessionStart")).toHaveLength(1);
    expect(readJson(settingsOf()).hooks.UserPromptSubmit[0].hooks).toHaveLength(2);
    await uninstall();
    expect(canon(settingsOf())).toBe(before);
  });

  test("uninstall removes both hooks, and --every-prompt is refused for anything but install claude", async () => {
    await install();
    expect((await uninstall()).code).toBe(0);
    expect(readdirSync(sb.fakeHome)).toEqual([]);
    expect((await taste(sb, ["install", "all", "--home", sb.fakeHome, "--every-prompt"])).code).toBe(2);
    expect((await taste(sb, ["install", "codex", "--home", sb.fakeHome, "--every-prompt"])).code).toBe(2);
    expect((await uninstall(["--every-prompt"])).code).toBe(2);
  });
});

describe("with the claude command", () => {
  function fakeClaude(): { dir: string; log: string } {
    const dir = join(sb.root, "fakebin");
    mkdirSync(dir);
    const log = join(sb.root, "claude.log");
    writeFileSync(
      join(dir, "claude"),
      `#!/bin/sh
echo "HOME=$HOME $*" >> "${log}"
case "$2" in
  add) printf '{"mcpServers":{"lightwell":{"type":"stdio","command":"%s","args":["mcp"]},"memory":{"command":"npx"}}}\\n' "$7" > "$HOME/.claude.json" ;;
  remove) printf '{"mcpServers":{"memory":{"command":"npx"}}}\\n' > "$HOME/.claude.json" ;;
esac
`,
      { mode: 0o755 },
    );
    return { dir, log };
  }
  const withPath = (dir: string) => ({ PATH: `${dir}:${process.env.PATH}` });

  test("the default mode registers the MCP server through `claude mcp add --scope user`, and removes it again", async () => {
    const { dir, log } = fakeClaude();
    mkdirSync(sb.fakeHome, { recursive: true });
    writeFileSync(claudeJsonOf(), '{"mcpServers":{"memory":{"command":"npx"}}}\n');
    const r = await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--bin", FAKE_BIN], { env: withPath(dir) });
    expect(r.code).toBe(0);
    const lines = readFileSync(log, "utf8").trim().split("\n");
    expect(lines.at(-1)).toBe(`HOME=${sb.fakeHome} mcp add --scope user lightwell -- ${FAKE_BIN} mcp`);
    expect(readJson(claudeJsonOf()).mcpServers.lightwell.args).toEqual(["mcp"]);

    const un = await taste(sb, ["uninstall", "claude", "--home", sb.fakeHome], { env: withPath(dir) });
    expect(un.code).toBe(0);
    expect(readFileSync(log, "utf8").trim().split("\n").at(-1)).toBe(`HOME=${sb.fakeHome} mcp remove --scope user lightwell`);
    expect(readJson(claudeJsonOf()).mcpServers.lightwell).toBeUndefined();
    expect(readJson(claudeJsonOf()).mcpServers.memory.command).toBe("npx");
  });

  test("installing again in the default mode is a true no-op: no claude command, no new backup, the server is re-registered only when it changed", async () => {
    const { dir, log } = fakeClaude();
    mkdirSync(sb.fakeHome, { recursive: true });
    writeFileSync(claudeJsonOf(), '{"mcpServers":{"memory":{"command":"npx"}}}\n');
    const run = (bin = FAKE_BIN) => taste(sb, ["install", "claude", "--home", sb.fakeHome, "--bin", bin, "--json"], { env: withPath(dir) });
    const first = await run();
    expect(first.code).toBe(0);
    const calls = () => readFileSync(log, "utf8").trim().split("\n");
    expect(calls()).toHaveLength(2);
    const backups = readdirSync(join(sb.state, "backups"));
    const before = readFileSync(claudeJsonOf(), "utf8");

    const again = await run();
    expect(again.code).toBe(0);
    expect(again.json<any>().backup_dir).toBeNull();
    expect(again.json<any>().changes.every((c: any) => c.action === "unchanged")).toBe(true);
    expect(calls()).toHaveLength(2);
    expect(readdirSync(join(sb.state, "backups"))).toEqual(backups);
    expect(readFileSync(claudeJsonOf(), "utf8")).toBe(before);

    const moved = await run(process.execPath);
    expect(moved.code).toBe(0);
    expect(calls()).toHaveLength(4);
    expect(moved.json<any>().backup_dir).not.toBeNull();
    expect(readJson(claudeJsonOf()).mcpServers.lightwell.command).toBe(process.execPath);

    const un = await taste(sb, ["uninstall", "claude", "--home", sb.fakeHome], { env: withPath(dir) });
    expect(un.code).toBe(0);
    expect(readJson(claudeJsonOf()).mcpServers.lightwell).toBeUndefined();
  });

  test("dry run in cli mode names the command and runs nothing", async () => {
    const { dir, log } = fakeClaude();
    const r = await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--bin", FAKE_BIN, "--dry-run"], { env: withPath(dir) });
    expect(r.stdout).toContain(`would run: ${join(dir, "claude")} mcp add --scope user lightwell -- ${FAKE_BIN} mcp`);
    expect(existsSync(log)).toBe(false);
  });

  test("without `claude` on PATH the server is written to .claude.json directly, with a note", async () => {
    const r = await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--bin", FAKE_BIN, "--json"], { env: { PATH: "/usr/bin:/bin" } });
    expect(r.code).toBe(0);
    expect(r.json<any>().mcp_mode).toBe("direct");
    expect(r.json<any>().notes[0]).toContain("`claude` is not on PATH");
    expect(readJson(claudeJsonOf()).mcpServers.lightwell.args).toEqual(["mcp"]);
    const plain = await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--bin", FAKE_BIN], { env: { PATH: "/usr/bin:/bin" } });
    expect(plain.stderr).toContain("note: `claude` is not on PATH");
  });
});
