// @dr DR-26, DR-35
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fixture, ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

describe("taste dispatcher", () => {
  test("version prints the package version", async () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    for (const args of [["version"], ["--version"]]) {
      const r = await taste(sb, args);
      expect(r.stdout).toBe(`lightwell ${pkg.version}\n`);
      expect(r.code).toBe(0);
    }
  });

  test("unknown commands and flags exit 2", async () => {
    const r = await taste(sb, ["frobnicate"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("unknown command 'frobnicate'");
    expect((await taste(sb, ["--bogus"])).code).toBe(2);
    expect((await taste(sb, ["add", "--bogus"])).code).toBe(2);
    expect((await taste(sb, ["add", "--title"])).code).toBe(2);
  });

  test("help and a bare call print usage and exit 0", async () => {
    for (const args of [[], ["help"], ["--help"], ["add", "--help"]]) {
      const r = await taste(sb, args);
      expect(r.code).toBe(0);
      expect(r.stdout).toContain("usage: taste");
    }
  });

  test("native-host with no messages exits 0 and writes nothing; hooks stay silent", async () => {
    const r = await taste(sb, ["native-host", "chrome-extension://x/"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
    const hook = await taste(sb, ["hook", "claude-prompt"], { stdin: "{}" });
    expect(hook.code).toBe(0);
    expect(hook.stdout).toBe("");
  });

  test("--home points one run at another library", async () => {
    const other = join(sb.root, "elsewhere");
    const r = await taste(sb, ["--home", other, "add", "--text", "hello", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().path.startsWith(other)).toBe(true);
    expect(existsSync(join(sb.home, "frames"))).toBe(false);
    expect(readdirSync(join(other, "frames")).length).toBe(1);
  });

  test("--quiet suppresses the kept line, errors still print", async () => {
    const ok = await taste(sb, ["add", fixture("night.png"), "--quiet"]);
    expect(ok.stdout).toBe("");
    const bad = await taste(sb, ["add", "/nonexistent.png", "--quiet"]);
    expect(bad.stderr).toContain("not kept");
  });

  test("stdout is a single JSON document with --json", async () => {
    const r = await taste(sb, ["add", fixture("night.png"), "--json"]);
    expect(() => JSON.parse(r.stdout)).not.toThrow();
    expect(r.stdout.endsWith("\n")).toBe(true);
    expect(r.stdout.trim().split("\n").length).toBe(1);
  });
});

describe("start-up cost (risk A6)", () => {
  test("main.ts statically imports only the small modules; commands load on demand", () => {
    const src = readFileSync(join(ROOT, "src", "cli", "main.ts"), "utf8");
    const staticImports = [...src.matchAll(/^import .* from "(.+)";$/gm)].map((m) => m[1]);
    expect(staticImports.sort()).toEqual(["../version.ts", "./args.ts", "./ctx.ts"].sort());
    expect(src).not.toContain("bun:sqlite");
  });
});
