// @dr DR-31
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { FAKE_BIN, canon, copyFixtureHome, entries, mtimes, readJson, residue, runInstall, runUninstall, tree } from "../harness-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const gemini = (name: string) => join(sb.fakeHome, ".gemini", name);
const count = (text: string, needle: string) => text.split(needle).length - 1;
const install = (extra: string[] = []) => runInstall(sb, "gemini", extra);
const uninstall = (extra: string[] = []) => runUninstall(sb, "gemini", extra);
const status = async (harness: string) => (await taste(sb, ["doctor", "--json", "--home", sb.fakeHome])).json<any>().integrations.find((i: any) => i.harness === harness);

describe("taste install gemini", () => {
  test("an empty home gets the BeforeAgent hook and the MCP server (the plan's jq line)", async () => {
    const r = await install();
    expect(r.code).toBe(0);
    const settings = readJson(gemini("settings.json"));
    expect(settings.mcpServers.lightwell.args[0]).toBe("mcp");
    expect(settings.mcpServers.lightwell.command).toBe(FAKE_BIN);
    expect(/hook gemini-before-agent$/.test(settings.hooks.BeforeAgent[0].hooks[0].command)).toBe(true);
    expect(settings.hooks.BeforeAgent[0].hooks[0]).toEqual({ type: "command", command: `${FAKE_BIN} hook gemini-before-agent`, timeout: 5000 });
    const md = readFileSync(gemini("GEMINI.md"), "utf8");
    expect(count(md, "lightwell:start")).toBe(1);
    expect(md).toContain(`library at ${sb.home}.`);
  });

  test("foreign keys, servers, hooks and GEMINI.md text are kept; the second run changes nothing", async () => {
    copyFixtureHome(sb);
    const before = readJson(gemini("settings.json"));
    await install();
    const once = tree(sb.fakeHome);
    const backups = readdirSync(join(sb.state, "backups"));
    const again = (await install(["--json"])).json<any>();
    expect(again.changes.map((c: any) => c.action)).toEqual(["unchanged", "unchanged"]);
    expect(tree(sb.fakeHome)).toEqual(once);
    expect(readdirSync(join(sb.state, "backups"))).toEqual(backups);

    const after = readJson(gemini("settings.json"));
    expect(after.theme).toBe("Default");
    expect(after.context).toEqual(before.context);
    expect(after.mcpServers.memory).toEqual(before.mcpServers.memory);
    expect(after.hooks.BeforeTool).toEqual(before.hooks.BeforeTool);
    expect(after.hooks.BeforeAgent[0]).toEqual(before.hooks.BeforeAgent[0]);
    expect(after.hooks.BeforeAgent).toHaveLength(2);
    expect(after.hooks.BeforeAgent[1].hooks[0].command).toBe(`${FAKE_BIN} hook gemini-before-agent`);
    expect(readFileSync(gemini("GEMINI.md"), "utf8").startsWith("# Gemini notes\n\nPrefer tabs.\n\n<!-- lightwell:start")).toBe(true);
  });

  test("uninstall reverts: settings.json equal after jq -S and byte for byte, GEMINI.md as before, no manifest left", async () => {
    copyFixtureHome(sb);
    const before = tree(sb.fakeHome);
    const beforeSorted = canon(gemini("settings.json"));
    await install();
    expect((await uninstall()).code).toBe(0);
    expect(canon(gemini("settings.json"))).toBe(beforeSorted);
    expect(tree(sb.fakeHome)).toEqual(before);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
  });

  test("an empty home is left empty and without a trace of Lightwell", async () => {
    await install();
    await uninstall();
    expect(entries(sb.fakeHome)).toEqual([]);
    expect(residue(sb.fakeHome)).toEqual([]);
  });

  test("uninstall works without the manifest", async () => {
    copyFixtureHome(sb);
    const beforeSorted = canon(gemini("settings.json"));
    const md = readFileSync(gemini("GEMINI.md"), "utf8");
    await install();
    Bun.spawnSync(["rm", join(sb.state, "install-manifest.json")]);
    expect((await uninstall()).code).toBe(0);
    expect(canon(gemini("settings.json"))).toBe(beforeSorted);
    expect(readFileSync(gemini("GEMINI.md"), "utf8")).toBe(md);
  });

  test("doctor reports not found, then installed-unverified, then not found again", async () => {
    expect((await status("gemini")).status).toBe("not found");
    await install();
    const s = await status("gemini");
    expect(s.status).toBe("installed-unverified");
    expect(s.detail).toContain("hooks, mcp, context block");
    await uninstall();
    expect((await status("gemini")).status).toBe("not found");
  });

  test("doctor says partial when one part was removed by hand", async () => {
    await install();
    const md = gemini("GEMINI.md");
    writeFileSync(md, "# mine\n");
    const s = await status("gemini");
    expect(s.status).toBe("partial");
    expect(s.detail).toBe("missing: context block");
  });

  test("a settings.json with comments is refused untouched", async () => {
    mkdirSync(gemini(""), { recursive: true });
    writeFileSync(gemini("settings.json"), '{\n  // my theme\n  "theme": "Default"\n}\n');
    const before = tree(sb.fakeHome);
    const r = await install();
    expect(r.code).toBe(6);
    expect(r.stderr).toContain("is not valid JSON");
    expect(tree(sb.fakeHome)).toEqual(before);
  });

  test("mcpServers or hooks of the wrong type are refused untouched", async () => {
    mkdirSync(gemini(""), { recursive: true });
    for (const body of [{ mcpServers: [] }, { hooks: { BeforeAgent: {} } }]) {
      writeFileSync(gemini("settings.json"), JSON.stringify(body));
      const before = tree(sb.fakeHome);
      const r = await install();
      expect(r.code).toBe(6);
      expect(tree(sb.fakeHome)).toEqual(before);
    }
  });

  test("settings that would stop Gemini CLI from using the install are reported", async () => {
    mkdirSync(gemini(""), { recursive: true });
    writeFileSync(gemini("settings.json"), JSON.stringify({ hooksConfig: { enabled: false }, context: { fileName: ["AGENTS.md"] } }));
    const r = await install();
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("hooksConfig.enabled is false");
    expect(r.stderr).toContain("does not list GEMINI.md");
    writeFileSync(gemini("settings.json"), JSON.stringify({ context: { fileName: "GEMINI.md" } }));
    expect((await install()).stderr).not.toContain("does not list");
  });

  test("--dry-run changes nothing", async () => {
    copyFixtureHome(sb);
    const times = mtimes(sb.fakeHome);
    const r = await install(["--dry-run"]);
    expect(r.code).toBe(0);
    expect((r.stdout.match(/^\+\+\+ /gm) ?? []).length).toBe(2);
    expect(mtimes(sb.fakeHome)).toEqual(times);
    expect(existsSync(join(sb.state, "backups"))).toBe(false);
  });

  test("the note says the install is unverified", async () => {
    expect((await install()).stderr).toContain("unverified");
  });
});
