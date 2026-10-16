// @dr DR-31
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { FAKE_BIN, canon, copyFixtureHome, entries, mtimes, readJson, residue, runInstall, runUninstall, tree } from "../harness-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const cursor = (name: string) => join(sb.fakeHome, ".cursor", name);
const install = (extra: string[] = []) => runInstall(sb, "cursor", extra);
const uninstall = (extra: string[] = []) => runUninstall(sb, "cursor", extra);
const status = async () => (await taste(sb, ["doctor", "--json", "--home", sb.fakeHome])).json<any>().integrations.find((i: any) => i.harness === "cursor");

describe("taste install cursor", () => {
  test("an empty home gets version 1, one sessionStart command and the MCP server (the plan's jq line)", async () => {
    const r = await install();
    expect(r.code).toBe(0);
    const hooks = readJson(cursor("hooks.json"));
    expect(hooks.version).toBe(1);
    expect(Object.keys(hooks)).toEqual(["version", "hooks"]);
    expect(/hook cursor-session$/.test(hooks.hooks.sessionStart[0].command)).toBe(true);
    expect(hooks.hooks.sessionStart).toEqual([{ command: `${FAKE_BIN} hook cursor-session` }]);
    expect(readJson(cursor("mcp.json")).mcpServers.lightwell).toEqual({ type: "stdio", command: FAKE_BIN, args: ["mcp"] });
  });

  test("foreign hooks and servers stay in order; the second run changes nothing", async () => {
    copyFixtureHome(sb);
    const before = readJson(cursor("hooks.json"));
    await install();
    const once = tree(sb.fakeHome);
    const backups = readdirSync(join(sb.state, "backups"));
    const again = (await install(["--json"])).json<any>();
    expect(again.changes.map((c: any) => c.action)).toEqual(["unchanged", "unchanged"]);
    expect(tree(sb.fakeHome)).toEqual(once);
    expect(readdirSync(join(sb.state, "backups"))).toEqual(backups);

    const after = readJson(cursor("hooks.json"));
    expect(after.hooks.afterFileEdit).toEqual(before.hooks.afterFileEdit);
    expect(after.hooks.sessionStart.slice(0, 2)).toEqual(before.hooks.sessionStart);
    expect(after.hooks.sessionStart).toHaveLength(3);
    expect(readJson(cursor("mcp.json")).mcpServers.memory.command).toBe("npx");
  });

  test("uninstall puts the files back byte for byte and leaves an empty home empty", async () => {
    copyFixtureHome(sb);
    const before = tree(sb.fakeHome);
    await install();
    await install();
    expect((await uninstall()).code).toBe(0);
    expect(tree(sb.fakeHome)).toEqual(before);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);

    const empty = await sandbox();
    try {
      await runInstall(empty, "cursor");
      await runUninstall(empty, "cursor");
      expect(entries(empty.fakeHome)).toEqual([]);
    } finally {
      empty.cleanup();
    }
  });

  test("uninstall works without the manifest, and a hooks.json that only held our entry is removed", async () => {
    copyFixtureHome(sb);
    const beforeSorted = canon(cursor("hooks.json"));
    await install();
    Bun.spawnSync(["rm", join(sb.state, "install-manifest.json")]);
    expect((await uninstall()).code).toBe(0);
    expect(canon(cursor("hooks.json"))).toBe(beforeSorted);

    const empty = await sandbox();
    try {
      await runInstall(empty, "cursor");
      Bun.spawnSync(["rm", join(empty.state, "install-manifest.json")]);
      await runUninstall(empty, "cursor");
      expect(residue(empty.fakeHome)).toEqual([]);
      expect(readJson(join(empty.fakeHome, ".cursor", "hooks.json"))).toEqual({});
    } finally {
      empty.cleanup();
    }
  });

  test("doctor reports not found, installed-unverified, then not found again", async () => {
    expect((await status()).status).toBe("not found");
    await install();
    expect((await status()).status).toBe("installed-unverified");
    await uninstall();
    expect((await status()).status).toBe("not found");
  });

  test("a hooks file with another version number keeps it", async () => {
    mkdirSync(cursor(""), { recursive: true });
    writeFileSync(cursor("hooks.json"), '{"version":2,"hooks":{}}\n');
    await install();
    expect(readJson(cursor("hooks.json")).version).toBe(2);
    await uninstall();
    expect(readJson(cursor("hooks.json"))).toEqual({ version: 2, hooks: {} });
  });

  test("wrong shapes are refused untouched", async () => {
    mkdirSync(cursor(""), { recursive: true });
    for (const [file, body] of [["hooks.json", { hooks: [] }], ["hooks.json", { hooks: { sessionStart: {} } }], ["mcp.json", { mcpServers: "x" }]] as const) {
      writeFileSync(cursor(file), JSON.stringify(body));
      const before = tree(sb.fakeHome);
      const r = await install();
      expect(r.code).toBe(6);
      expect(tree(sb.fakeHome)).toEqual(before);
      Bun.spawnSync(["rm", cursor(file)]);
    }
  });

  test("--dry-run changes nothing, and the note explains what Cursor gets", async () => {
    copyFixtureHome(sb);
    const times = mtimes(sb.fakeHome);
    const r = await install(["--dry-run"]);
    expect((r.stdout.match(/^\+\+\+ /gm) ?? []).length).toBe(2);
    expect(mtimes(sb.fakeHome)).toEqual(times);
    expect(r.stderr).toContain("no per-prompt hook");
    expect(r.stderr).toContain("unverified");
  });
});
