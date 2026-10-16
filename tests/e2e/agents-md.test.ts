// @dr DR-31, DR-32
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox, type Sandbox } from "../helpers.ts";
import { copyProject, entries, mtimes, runInstall, runUninstall, tree } from "../harness-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const count = (text: string, needle: string) => text.split(needle).length - 1;
const install = (project: string, extra: string[] = []) => runInstall(sb, "agents-md", ["--project", project, ...extra]);
const uninstall = (project: string, extra: string[] = []) => runUninstall(sb, "agents-md", ["--project", project, ...extra]);

describe("taste install agents-md", () => {
  test("a folder without AGENTS.md gets the block with the library path filled in, and uninstall removes the file again", async () => {
    const proj = copyProject(sb, "none");
    const before = entries(proj);
    const r = await install(proj);
    expect(r.code).toBe(0);
    const text = readFileSync(join(proj, "AGENTS.md"), "utf8");
    expect(text.startsWith("<!-- lightwell:start v1 (managed by `taste install agents-md`; edits inside are replaced) -->\n")).toBe(true);
    expect(text.endsWith("<!-- lightwell:end -->\n")).toBe(true);
    expect(text).toContain(`local Lightwell library at ${sb.home}.`);
    expect(text).toContain(`${sb.home}/frames`);
    expect(text).not.toContain("{lib}");
    expect(count(text, "lightwell:start")).toBe(1);
    expect(existsSync(join(proj, "CLAUDE.md"))).toBe(false);
    expect(r.stderr).toContain("no CLAUDE.md here");

    expect((await uninstall(proj)).code).toBe(0);
    expect(entries(proj)).toEqual(before);
  });

  test("reinstalling leaves exactly one block and changes no file and no backup", async () => {
    const proj = copyProject(sb, "claude-noimport");
    await install(proj);
    const once = tree(proj);
    const backups = existsSync(join(sb.state, "backups")) ? readdirSync(join(sb.state, "backups")) : [];
    const again = await install(proj, ["--json"]);
    expect(again.code).toBe(0);
    expect(again.json<any>().changes.map((c: any) => c.action)).toEqual(["unchanged", "unchanged"]);
    expect(tree(proj)).toEqual(once);
    expect(count(readFileSync(join(proj, "AGENTS.md"), "utf8"), "lightwell:start")).toBe(1);
    expect(readdirSync(join(sb.state, "backups"))).toEqual(backups);
  });

  test("CLAUDE.md without the import gets @AGENTS.md once; uninstall restores both files byte for byte", async () => {
    const proj = copyProject(sb, "claude-noimport");
    const before = tree(proj);
    await install(proj);
    await install(proj);
    const claude = readFileSync(join(proj, "CLAUDE.md"), "utf8");
    expect(claude).toBe(`${before["/CLAUDE.md"]}@AGENTS.md\n`);
    expect(count(claude, "@AGENTS.md")).toBe(1);
    const agents = readFileSync(join(proj, "AGENTS.md"), "utf8");
    expect(agents.startsWith(`${before["/AGENTS.md"]}\n<!-- lightwell:start`)).toBe(true);

    expect((await uninstall(proj)).code).toBe(0);
    expect(tree(proj)).toEqual(before);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
  });

  test("a CLAUDE.md that already imports AGENTS.md is not touched, before or after the uninstall", async () => {
    const proj = copyProject(sb, "claude-import");
    const before = tree(proj);
    await install(proj);
    expect(readFileSync(join(proj, "CLAUDE.md"), "utf8")).toBe(before["/CLAUDE.md"]!);
    expect(readFileSync(join(proj, "AGENTS.md"), "utf8")).toContain("lightwell:start");
    await uninstall(proj);
    expect(tree(proj)).toEqual(before);
  });

  test("edits inside the block are replaced and text around it is kept", async () => {
    const proj = copyProject(sb, "claude-noimport");
    await install(proj);
    const file = join(proj, "AGENTS.md");
    const edited = readFileSync(file, "utf8").replace("## Lightwell taste library", "## Lightwell taste library\nMY OWN LINE") + "\n## After\nowner text\n";
    writeFileSync(file, edited);
    await install(proj);
    const fixed = readFileSync(file, "utf8");
    expect(fixed).not.toContain("MY OWN LINE");
    expect(fixed).toContain("# Agent notes");
    expect(fixed.endsWith("\n## After\nowner text\n")).toBe(true);
    expect(count(fixed, "lightwell:start")).toBe(1);
    await uninstall(proj);
    expect(readFileSync(file, "utf8")).toBe("# Agent notes\n\n- Run bun test before committing.\n\n## After\nowner text\n");
  });

  test("files without a final newline and with CRLF line endings round-trip", async () => {
    for (const original of ["# Notes\nno newline", "# Notes\r\n\r\ntext\r\n", "", "\n\n"]) {
      const proj = copyProject(sb, "none", `p-${original.length}`);
      writeFileSync(join(proj, "AGENTS.md"), original);
      await install(proj);
      expect(count(readFileSync(join(proj, "AGENTS.md"), "utf8"), "lightwell:start")).toBe(1);
      await uninstall(proj);
      expect(readFileSync(join(proj, "AGENTS.md"), "utf8")).toBe(original);
    }
  });

  test("CLAUDE.md and AGENTS.md being the same file gets no import line", async () => {
    const proj = copyProject(sb, "none");
    writeFileSync(join(proj, "AGENTS.md"), "# Shared\n");
    symlinkSync("AGENTS.md", join(proj, "CLAUDE.md"));
    const r = await install(proj);
    expect(r.code).toBe(0);
    const text = readFileSync(join(proj, "AGENTS.md"), "utf8");
    expect(count(text, "@AGENTS.md")).toBe(0);
    expect(r.stderr).toContain("same file");
    await uninstall(proj);
    expect(readFileSync(join(proj, "AGENTS.md"), "utf8")).toBe("# Shared\n");
  });

  test("an AGENTS.md written through a symlink keeps the link", async () => {
    const proj = copyProject(sb, "none");
    writeFileSync(join(proj, "shared.md"), "# Shared\n");
    symlinkSync("shared.md", join(proj, "AGENTS.md"));
    await install(proj);
    expect(readFileSync(join(proj, "shared.md"), "utf8")).toContain("lightwell:start");
    await uninstall(proj);
    expect(readFileSync(join(proj, "shared.md"), "utf8")).toBe("# Shared\n");
    expect(existsSync(join(proj, "AGENTS.md"))).toBe(true);
  });

  test("uninstall works without the manifest for the block and leaves a hand-written import alone", async () => {
    const proj = copyProject(sb, "claude-noimport");
    const before = tree(proj);
    await install(proj);
    Bun.spawnSync(["rm", join(sb.state, "install-manifest.json")]);
    expect((await uninstall(proj)).code).toBe(0);
    expect(readFileSync(join(proj, "AGENTS.md"), "utf8")).toBe(before["/AGENTS.md"]!);
    expect(readFileSync(join(proj, "CLAUDE.md"), "utf8")).toBe(`${before["/CLAUDE.md"]}@AGENTS.md\n`);
  });

  test("a start marker without an end marker is refused and nothing is written", async () => {
    const proj = copyProject(sb, "claude-noimport");
    writeFileSync(join(proj, "AGENTS.md"), "# Notes\n<!-- lightwell:start v1 -->\nbroken\n");
    const before = tree(proj);
    const r = await install(proj);
    expect(r.code).toBe(6);
    expect(r.stderr).toContain("without a lightwell:end");
    expect(tree(proj)).toEqual(before);
  });

  test("--dry-run prints a diff and writes nothing", async () => {
    const proj = copyProject(sb, "claude-noimport");
    const before = mtimes(proj);
    const files = tree(proj);
    const r = await install(proj, ["--dry-run"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("dry run");
    expect(r.stdout).toMatch(/^\+\+\+ .*AGENTS\.md$/m);
    expect(r.stdout).toMatch(/^\+@AGENTS\.md$/m);
    expect(mtimes(proj)).toEqual(before);
    expect(tree(proj)).toEqual(files);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
    expect(existsSync(join(sb.state, "backups"))).toBe(false);
  });

  test("usage errors: no project, a folder that does not exist", async () => {
    expect((await runInstall(sb, "agents-md")).code).toBe(2);
    expect((await install(join(sb.root, "nope"))).code).toBe(3);
  });

  test("a project folder deleted after the install is forgotten by uninstall", async () => {
    const proj = copyProject(sb, "none");
    await install(proj);
    Bun.spawnSync(["rm", "-rf", proj]);
    const r = await uninstall(proj);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("no longer exists");
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
  });
});
