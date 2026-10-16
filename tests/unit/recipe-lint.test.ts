// @dr DR-04
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../helpers.ts";

const IOS = join(ROOT, "integrations", "ios");
let tmp: string;
beforeAll(() => void (tmp = mkdtempSync(join(tmpdir(), "lw-recipe-"))));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function lint(readme: string, schema?: string) {
  const dir = mkdtempSync(join(tmp, "r-"));
  writeFileSync(join(dir, "README.md"), readme);
  if (schema === undefined) copyFileSync(join(IOS, "sidecar.schema.json"), join(dir, "sidecar.schema.json"));
  else writeFileSync(join(dir, "sidecar.schema.json"), schema);
  const r = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "recipe-lint.ts"), join(dir, "README.md")]);
  return { code: r.exitCode, out: r.stdout.toString() };
}

const readme = readFileSync(join(IOS, "README.md"), "utf8");
const schema = readFileSync(join(IOS, "sidecar.schema.json"), "utf8");

describe("recipe lint", () => {
  test("the shipped recipe passes and names the five share sheet inputs", () => {
    const r = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "recipe-lint.ts"), join(IOS, "README.md")]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout.toString().trim()).toMatch(/^recipe PASS inputs=URLs,Text,Images,Media,Safari web pages actions=\d+$/);
  });

  test("a missing input type, a Save File that asks where, a wrong folder, a missing Otherwise and a missing txt name each fail", () => {
    const cases: Array<[string, string, string]> = [
      ["Receive URLs, Text, Images, Media, Safari web pages", "Receive URLs, Text, Images, Media", "does not receive 'Safari web pages'"],
      ["`Lightwell Inbox/`. Ask Where to Save: off. Overwrite If File Exists: off.\n6.", "`Lightwell Inbox/`. Ask Where to Save: on. Overwrite If File Exists: off.\n6.", "Ask Where to Save off"],
      ["Save File: Shortcut Input to `Lightwell Inbox/`", "Save File: Shortcut Input to `Downloads/`", "does not name the folder"],
      ["\n6. Otherwise:\n", "\n6. Continue:\n", "Otherwise"],
      ["`lw-Stamp.lightwell.txt`. Include File Extension: on.\n8.", "`lw-Stamp.txt`. Include File Extension: on.\n8.", "lw-Stamp.lightwell.txt"],
    ];
    for (const [from, to, expectText] of cases) {
      expect(readme).toContain(from);
      const r = lint(readme.replace(from, to));
      expect(r.code).toBe(1);
      expect(r.out).toContain(expectText);
    }
  });

  test("an example that breaks the schema fails, and so does a schema that drifts from the keys the daemon reads", () => {
    const bad = readme.replace('"note": "the dusty rose card, for the pantone page"', '"notes": "the dusty rose card"');
    expect(lint(bad).out).toContain("unknown key 'notes'");
    expect(lint(readme.replace("2026-10-01T10:15:00+01:00", "yesterday")).out).toContain("not an ISO 8601");
    const drift = JSON.parse(schema);
    drift.properties.extra = { type: "string" };
    expect(lint(readme, JSON.stringify(drift)).out).toContain("differ from the keys the daemon reads");
  });

  test("an out of order action and a dash fail", () => {
    expect(lint(readme.replace("\n3. If Shortcut", "\n4. If Shortcut")).out).toContain("out of order");
    expect(lint(readme.replace("Build one Shortcut", `Build one Shortcut ${String.fromCharCode(0x2014)}`)).out).toContain("dash");
  });
});
