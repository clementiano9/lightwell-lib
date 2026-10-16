// @dr DR-31, DR-32, T-05
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { copyFixtureHome, copyProject, entries, mtimes, residue, runInstall, runUninstall, tree } from "../harness-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const installAll = (proj: string | null, extra: string[] = []) => runInstall(sb, "all", ["--mcp-mode", "direct", ...(proj ? ["--project", proj] : []), ...extra]);
const uninstallAll = (extra: string[] = []) => runUninstall(sb, "all", extra);
const doctor = async (): Promise<Array<{ harness: string; status: string; detail: string }>> => (await taste(sb, ["doctor", "--json", "--home", sb.fakeHome])).json<any>().integrations;
const statuses = async () => Object.fromEntries((await doctor()).map((i) => [i.harness, i.status]));

describe("taste install all / uninstall all", () => {
  test("the plan's flow: install everything, doctor shows the two statuses, uninstall leaves nothing", async () => {
    copyFixtureHome(sb);
    const proj = copyProject(sb, "claude-noimport");
    const homeBefore = tree(sb.fakeHome);
    const projBefore = tree(proj);

    const r = await installAll(proj);
    expect(r.code).toBe(0);
    const docs = await doctor();
    expect([...new Set(docs.map((i) => i.status))].sort()).toEqual(["installed", "installed-unverified"]);
    expect(await statuses()).toEqual({ claude: "installed", codex: "installed-unverified", gemini: "installed-unverified", cursor: "installed-unverified", "agents-md": "installed" });
    expect(residue(sb.fakeHome, proj).length).toBeGreaterThan(5);
    expect(tree(sb.fakeHome)).not.toEqual(homeBefore);

    const un = await uninstallAll();
    expect(un.code).toBe(0);
    expect(residue(sb.fakeHome, proj)).toEqual([]);
    expect(tree(sb.fakeHome)).toEqual(homeBefore);
    expect(tree(proj)).toEqual(projBefore);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
  });

  test("an empty home and a folder without AGENTS.md come back empty", async () => {
    const proj = copyProject(sb, "none");
    const projBefore = entries(proj);
    await installAll(proj);
    expect(entries(sb.fakeHome)).toEqual(expect.arrayContaining(["/.claude/settings.json", "/.codex/hooks.json", "/.gemini/settings.json", "/.cursor/hooks.json", "/.agents/skills/lightwell/SKILL.md"]));
    await uninstallAll();
    expect(entries(sb.fakeHome)).toEqual([]);
    expect(entries(proj)).toEqual(projBefore);
    expect(residue(sb.fakeHome, proj)).toEqual([]);
  });

  test("a second install changes no file and makes no new backup", async () => {
    copyFixtureHome(sb);
    const proj = copyProject(sb, "claude-noimport");
    await installAll(proj);
    const home = tree(sb.fakeHome);
    const project = tree(proj);
    const backups = readdirSync(join(sb.state, "backups"));
    const again = await installAll(proj, ["--json"]);
    expect(again.code).toBe(0);
    const items = again.json<any>().items;
    expect(items.map((i: any) => i.target)).toEqual(["shim", "claude", "codex", "gemini", "cursor", "agents-md"]);
    expect(items.flatMap((i: any) => i.changes.map((c: any) => c.action)).every((a: string) => a === "unchanged")).toBe(true);
    expect(tree(sb.fakeHome)).toEqual(home);
    expect(tree(proj)).toEqual(project);
    expect(readdirSync(join(sb.state, "backups"))).toEqual(backups);
  });

  test("before any install every harness is not found", async () => {
    expect(await statuses()).toEqual({ claude: "not found", codex: "not found", gemini: "not found", cursor: "not found" });
  });

  test("without --project no AGENTS.md block is written and the note says so", async () => {
    const r = await installAll(null);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("no --project given");
    expect(Object.keys(await statuses())).toEqual(["claude", "codex", "gemini", "cursor"]);
  });

  test("a harness live run recorded in live-verified.json turns unverified into installed", async () => {
    await installAll(null);
    writeFileSync(join(sb.state, "live-verified.json"), JSON.stringify({ codex: "2026-10-01T12:00:00+01:00" }));
    expect(await statuses()).toMatchObject({ codex: "installed", gemini: "installed-unverified", cursor: "installed-unverified" });
  });

  test("one failing harness does not stop the others; exit 10 and the error is listed", async () => {
    mkdirSync(join(sb.fakeHome, ".gemini"), { recursive: true });
    writeFileSync(join(sb.fakeHome, ".gemini", "settings.json"), "{ nope");
    const r = await installAll(null, ["--json"]);
    expect(r.code).toBe(10);
    expect(r.stderr).toContain("install failed");
    const out = r.json<any>();
    expect(out.items.map((i: any) => i.target)).toEqual(["shim", "claude", "codex", "cursor"]);
    expect(out.errors).toHaveLength(1);
    expect(readFileSync(join(sb.fakeHome, ".gemini", "settings.json"), "utf8")).toBe("{ nope");
    expect(await statuses()).toMatchObject({ claude: "installed", codex: "installed-unverified", cursor: "installed-unverified", gemini: "not found" });
    writeFileSync(join(sb.fakeHome, ".gemini", "settings.json"), "{}\n");
    expect((await uninstallAll()).code).toBe(0);
    expect(residue(sb.fakeHome)).toEqual([]);
  });

  test("--dry-run for all writes nothing and prints a diff per file", async () => {
    copyFixtureHome(sb);
    const proj = copyProject(sb, "claude-noimport");
    const times = mtimes(sb.fakeHome);
    const projTimes = mtimes(proj);
    const r = await installAll(proj, ["--dry-run"]);
    expect(r.code).toBe(0);
    expect((r.stdout.match(/^\+\+\+ /gm) ?? []).length).toBeGreaterThanOrEqual(12);
    expect(mtimes(sb.fakeHome)).toEqual(times);
    expect(mtimes(proj)).toEqual(projTimes);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
    expect(existsSync(join(sb.state, "backups"))).toBe(false);
  });

  test("uninstall all removes only the projects recorded for the same home", async () => {
    const proj = copyProject(sb, "none");
    await installAll(proj);
    const other = await sandbox();
    try {
      const otherHome = join(other.root, "elsewhere");
      mkdirSync(otherHome);
      const r = await taste(sb, ["uninstall", "all", "--home", otherHome]);
      expect(r.code).toBe(0);
      expect(readFileSync(join(proj, "AGENTS.md"), "utf8")).toContain("lightwell:start");
    } finally {
      other.cleanup();
    }
    await uninstallAll();
    expect(existsSync(join(proj, "AGENTS.md"))).toBe(false);
  });

  test("uninstall all with --project also covers a folder that was installed by hand", async () => {
    const proj = copyProject(sb, "claude-noimport");
    const before = tree(proj);
    await runInstall(sb, "agents-md", ["--project", proj]);
    expect((await uninstallAll(["--project", proj])).code).toBe(0);
    expect(tree(proj)).toEqual(before);
  });

  test("a part removed by hand shows as partial", async () => {
    await installAll(null);
    Bun.spawnSync(["rm", "-rf", join(sb.fakeHome, ".agents")]);
    const codex = (await doctor()).find((i) => i.harness === "codex")!;
    expect(codex.status).toBe("partial");
    expect(codex.detail).toBe("missing: skill");
  });

  test("usage: unknown targets and a missing target", async () => {
    expect((await taste(sb, ["install", "windsurf", "--home", sb.fakeHome])).code).toBe(2);
    expect((await taste(sb, ["install"])).code).toBe(2);
    expect((await taste(sb, ["install", "all", "--mcp-mode", "sideways", "--home", sb.fakeHome])).code).toBe(2);
  });
});
