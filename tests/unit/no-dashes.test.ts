// @dr DR-24
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT } from "../helpers.ts";

// Built from code points so this file does not contain the characters itself.
const BANNED = new RegExp(`[${String.fromCharCode(0x2014)}${String.fromCharCode(0x2013)}]`);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "fixtures" || e.name === "node_modules" || e.name === "spikes" ? [] : walk(p);
    return /\.(ts|mjs|js|sh|json|md|css|html|plist|tmpl)$/.test(e.name) ? [p] : [];
  });
}

describe("no em or en dashes in code, docs and user-facing strings", () => {
  test("src, tests, scripts, the root docs and the ux-steps documents (quoted research is left alone)", () => {
    const files = [
      ...walk(join(ROOT, "src")),
      ...walk(join(ROOT, "tests")),
      ...walk(join(ROOT, "scripts")).filter((f) => !/bench-vision|build-swift/.test(f)),
      join(ROOT, "package.json"),
      ...readdirSync(join(ROOT, "ux-steps")).filter((f) => /\.(md|html|css)$/.test(f)).map((f) => join(ROOT, "ux-steps", f)),
      ...["PRD.md", "IMPLEMENTATION_PLAN.md", "README.md"].map((f) => join(ROOT, f)),
      // Local notes that a fresh clone does not have.
      ...["BUILD_LOG.md", "HANDOFF.md", "OWNER_STEPS.md"].map((f) => join(ROOT, f)).filter(existsSync),
    ];
    const offenders = files.filter((f) => BANNED.test(readFileSync(f, "utf8"))).map((f) => relative(ROOT, f));
    expect(offenders).toEqual([]);
  });
});
