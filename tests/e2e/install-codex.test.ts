// @dr DR-31
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { codexTargets } from "../../src/install/codex.ts";
import { ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";
import { FAKE_BIN, canon, copyFixtureHome, entries, mtimes, readJson, residue, runInstall, runUninstall, tree } from "../harness-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const codex = (name: string) => join(sb.fakeHome, ".codex", name);
const skill = () => join(sb.fakeHome, ".agents", "skills", "lightwell", "SKILL.md");
const ours = (event: string) => readJson(codex("hooks.json")).hooks[event].flatMap((g: any) => g.hooks).filter((h: any) => / hook codex-/.test(h.command));
const toml = (file = codex("config.toml")): any => Bun.TOML.parse(readFileSync(file, "utf8"));
const count = (text: string, needle: string) => text.split(needle).length - 1;
const install = (extra: string[] = []) => runInstall(sb, "codex", extra);
const uninstall = (extra: string[] = []) => runUninstall(sb, "codex", extra);

describe("taste install codex", () => {
  test("adds one hook per event, the MCP table, the skill and the AGENTS.md block; foreign entries stay", async () => {
    copyFixtureHome(sb);
    const before = readJson(codex("hooks.json"));
    const r = await install();
    expect(r.code).toBe(0);

    expect(ours("UserPromptSubmit")).toEqual([{ type: "command", command: `${FAKE_BIN} hook codex-prompt`, timeout: 5 }]);
    expect(ours("SessionStart")).toEqual([{ type: "command", command: `${FAKE_BIN} hook codex-session`, timeout: 5 }]);
    const hooks = readJson(codex("hooks.json")).hooks;
    expect(hooks.SessionStart.find((g: any) => g.matcher).matcher).toBe("startup|resume|clear|compact");
    expect(hooks.UserPromptSubmit.find((g: any) => g.matcher)).toBeUndefined();
    expect(hooks.PostToolUse).toEqual(before.hooks.PostToolUse);
    expect(hooks.Stop).toEqual(before.hooks.Stop);
    expect(hooks.UserPromptSubmit[0]).toEqual(before.hooks.UserPromptSubmit[0]);

    const config = toml();
    expect(config.mcp_servers.lightwell.command).toBe(FAKE_BIN);
    expect(config.mcp_servers.lightwell.args[0]).toBe("mcp");
    expect(config.mcp_servers.memory.command).toBe("npx");
    expect(config.model).toBe("gpt-5.1-codex-max");
    expect(readFileSync(codex("config.toml"), "utf8").startsWith('model = "gpt-5.1-codex-max"\n')).toBe(true);

    expect(readFileSync(skill(), "utf8")).toBe(readFileSync(join(ROOT, "templates", "skill", "SKILL.md"), "utf8"));
    const agents = readFileSync(codex("AGENTS.md"), "utf8");
    expect(agents.startsWith("# Global Codex rules\n\nKeep answers short.\n\n<!-- lightwell:start v1")).toBe(true);
    expect(count(agents, "lightwell:start")).toBe(1);
    expect(agents).toContain(`library at ${sb.home}.`);
  });

  test("the second run changes nothing and makes no new backup", async () => {
    copyFixtureHome(sb);
    await install();
    const files = tree(sb.fakeHome);
    const backups = readdirSync(join(sb.state, "backups"));
    const again = (await install(["--json"])).json<any>();
    expect(again.changes.map((c: any) => c.action)).toEqual(["unchanged", "unchanged", "unchanged", "unchanged"]);
    expect(again.backup_dir).toBeNull();
    expect(tree(sb.fakeHome)).toEqual(files);
    expect(readdirSync(join(sb.state, "backups"))).toEqual(backups);
    expect(count(readFileSync(codex("config.toml"), "utf8"), "lightwell:start")).toBe(1);
    expect(ours("UserPromptSubmit")).toHaveLength(1);
  });

  test("uninstall puts every file back byte for byte", async () => {
    copyFixtureHome(sb);
    const before = tree(sb.fakeHome);
    await install();
    await install();
    const un = await uninstall();
    expect(un.code).toBe(0);
    expect(tree(sb.fakeHome)).toEqual(before);
    expect(existsSync(join(sb.fakeHome, ".agents"))).toBe(false);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
    expect((await uninstall()).code).toBe(0);
    expect(tree(sb.fakeHome)).toEqual(before);
  });

  test("an empty home is left empty again", async () => {
    await install();
    expect(existsSync(codex("hooks.json"))).toBe(true);
    expect(entries(sb.fakeHome)).toEqual(expect.arrayContaining(["/.agents/skills/lightwell/SKILL.md", "/.codex/config.toml"]));
    await uninstall();
    expect(entries(sb.fakeHome)).toEqual([]);
    expect(residue(sb.fakeHome)).toEqual([]);
  });

  test("uninstall works without the manifest (hooks.json equal after jq -S, config.toml and AGENTS.md as before)", async () => {
    copyFixtureHome(sb);
    const before = tree(sb.fakeHome);
    const beforeHooks = canon(codex("hooks.json"));
    await install();
    Bun.spawnSync(["rm", join(sb.state, "install-manifest.json")]);
    expect((await uninstall()).code).toBe(0);
    expect(canon(codex("hooks.json"))).toBe(beforeHooks);
    expect(readFileSync(codex("config.toml"), "utf8")).toBe(before["/.codex/config.toml"]!);
    expect(readFileSync(codex("AGENTS.md"), "utf8")).toBe(before["/.codex/AGENTS.md"]!);
    expect(existsSync(skill())).toBe(false);
  });

  test("a config.toml without a final newline or with CRLF line endings round-trips", async () => {
    for (const original of ['model = "x"', 'model = "x"\r\n\r\n[a]\r\nb = 1\r\n', ""]) {
      mkdirSync(codex(""), { recursive: true });
      writeFileSync(codex("config.toml"), original);
      await install();
      expect(toml().mcp_servers.lightwell.args).toEqual(["mcp"]);
      await uninstall();
      expect(readFileSync(codex("config.toml"), "utf8")).toBe(original);
    }
  });

  test("a table written by hand is left alone, with a note, and survives the uninstall", async () => {
    mkdirSync(codex(""), { recursive: true });
    const mine = '[mcp_servers.lightwell]\ncommand = "/opt/my-taste"\nargs = ["mcp", "--debug"]\n';
    writeFileSync(codex("config.toml"), mine);
    const r = await install();
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("was not written by Lightwell");
    expect(readFileSync(codex("config.toml"), "utf8")).toBe(mine);
    await uninstall();
    expect(readFileSync(codex("config.toml"), "utf8")).toBe(mine);
  });

  test("invalid TOML, an inline mcp_servers table and invalid JSON are refused and nothing at all is written", async () => {
    copyFixtureHome(sb);
    const cases: Array<[string, string, string]> = [
      ["config.toml", "this is = = not toml", "is not valid TOML"],
      ["config.toml", 'mcp_servers = { memory = { command = "npx" } }\n', "defines mcp_servers inline"],
      ["hooks.json", "{ not json", "is not valid JSON"],
    ];
    for (const [file, content, message] of cases) {
      const original = readFileSync(codex(file), "utf8");
      writeFileSync(codex(file), content);
      const before = tree(sb.fakeHome);
      const r = await install();
      expect(r.code).toBe(6);
      expect(r.stderr).toContain(message);
      expect(tree(sb.fakeHome)).toEqual(before);
      expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
      writeFileSync(codex(file), original);
    }
  });

  test("file modes survive (config.toml is 600 on a real install) and a symlinked hooks.json is written through", async () => {
    copyFixtureHome(sb);
    chmodSync(codex("config.toml"), 0o600);
    mkdirSync(join(sb.root, "dotfiles"), { recursive: true });
    const real = join(sb.root, "dotfiles", "hooks.json");
    writeFileSync(real, readFileSync(codex("hooks.json")));
    Bun.spawnSync(["rm", codex("hooks.json")]);
    symlinkSync(real, codex("hooks.json"));
    await install();
    expect(statSync(codex("config.toml")).mode & 0o777).toBe(0o600);
    expect(lstatSync(codex("hooks.json")).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf8")).toContain("hook codex-prompt");
    await uninstall();
    expect(readFileSync(real, "utf8")).not.toContain("codex-");
  });

  test("AGENTS.override.md is reported because Codex reads it instead of AGENTS.md", async () => {
    mkdirSync(codex(""), { recursive: true });
    writeFileSync(codex("AGENTS.override.md"), "# Override\n");
    const r = await install();
    expect(r.stderr).toContain("AGENTS.override.md exists and takes precedence");
  });

  test("the trust step is printed once per install", async () => {
    const r = await install();
    expect(r.stderr).toContain("/hooks");
    expect(r.stderr).toContain("trust");
  });

  test("--dry-run prints diffs for all four files and changes nothing", async () => {
    copyFixtureHome(sb);
    const before = mtimes(sb.fakeHome);
    const files = tree(sb.fakeHome);
    const r = await install(["--dry-run"]);
    expect(r.code).toBe(0);
    expect((r.stdout.match(/^\+\+\+ /gm) ?? []).length).toBe(4);
    expect(mtimes(sb.fakeHome)).toEqual(before);
    expect(tree(sb.fakeHome)).toEqual(files);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
    expect(existsSync(join(sb.state, "backups"))).toBe(false);
  });

  test("backups are byte copies of what was replaced", async () => {
    copyFixtureHome(sb);
    const before = tree(sb.fakeHome);
    const r = (await install(["--json"])).json<any>();
    const copy = (rel: string) => readFileSync(join(r.backup_dir, sb.fakeHome.replace(/^\//, ""), rel), "latin1");
    expect(copy(".codex/hooks.json")).toBe(before["/.codex/hooks.json"]!);
    expect(copy(".codex/config.toml")).toBe(before["/.codex/config.toml"]!);
    expect(copy(".codex/AGENTS.md")).toBe(before["/.codex/AGENTS.md"]!);
  });

  test("a changed binary path replaces the entries in place", async () => {
    copyFixtureHome(sb);
    await install();
    const other = join(sb.root, "other bin", "taste");
    mkdirSync(join(sb.root, "other bin"), { recursive: true });
    writeFileSync(other, "#!/bin/sh\n");
    chmodSync(other, 0o755);
    await taste(sb, ["install", "codex", "--home", sb.fakeHome, "--bin", other]);
    expect(ours("UserPromptSubmit")).toHaveLength(1);
    expect(ours("UserPromptSubmit")[0].command).toBe(`'${other}' hook codex-prompt`);
    expect(toml().mcp_servers.lightwell.command).toBe(other);
    expect(count(readFileSync(codex("config.toml"), "utf8"), "lightwell:start")).toBe(1);
  });

  test("CODEX_HOME moves the config folder unless --home is given", () => {
    expect(codexTargets("/h", { CODEX_HOME: "/x/codex" }, false).hooks).toBe("/x/codex/hooks.json");
    expect(codexTargets("/h", { CODEX_HOME: "/x/codex" }, true).hooks).toBe("/h/.codex/hooks.json");
    expect(codexTargets("/h", {}, false).skillsDir).toBe("/h/.agents/skills");
  });
});
