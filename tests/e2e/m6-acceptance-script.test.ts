// @dr DR-01, DR-06
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, sandbox } from "../helpers.ts";

// Gate checks C6 and C7 trust the exit code of scripts/m6-acceptance.sh, whose checks run inside subshells. These tests run
// copies of the script with a deliberately broken check and expect a failure exit; the real script's logic is not edited.
const SCRIPT = readFileSync(join(ROOT, "scripts", "m6-acceptance.sh"), "utf8");
const hasBinary = existsSync(join(ROOT, "dist", "taste"));

function runCopy(edit: (s: string) => string): { code: number; out: string } {
  const sb = sandbox();
  try {
    const copy = join(sb.root, "m6-copy.sh");
    writeFileSync(copy, edit(SCRIPT.replace('ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)', `ROOT=${JSON.stringify(ROOT)}`)));
    const r = Bun.spawnSync(["bash", copy, "T3"], { cwd: ROOT, stdout: "pipe", stderr: "pipe", env: { ...process.env, TMPDIR: sb.root } });
    return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
  } finally {
    sb.cleanup();
  }
}

describe.skipIf(!hasBinary)("scripts/m6-acceptance.sh", () => {
  test("an untouched copy passes T3, so the cases below fail because of what was broken", () => {
    const r = runCopy((s) => s);
    expect(r.out).toContain("M6 ACCEPTANCE PASS");
    expect(r.code).toBe(0);
  }, 60_000);

  test("a failed check inside a subshell makes the exit code 1", () => {
    const r = runCopy((s) => s.replace('report "T3 origin shape"', 'report "T3 forced" "a" "b"\n    report "T3 origin shape"'));
    expect(r.out).toContain("FAIL T3 forced: expected 'a' got 'b'");
    expect(r.out).toContain("M6 ACCEPTANCE FAIL (1)");
    expect(r.code).toBe(1);
  }, 60_000);

  test("a subshell that dies before its last check is a failure too", () => {
    const r = runCopy((s) => s.replace('report "T3 origin shape"', 'echo "$NOT_SET_ANYWHERE" >/dev/null\n    report "T3 origin shape"'));
    expect(r.out).toContain("FAIL T3: the check stopped early");
    expect(r.code).toBe(1);
  }, 60_000);

  test("the timed keep is preceded by one untimed keep, and no failure is counted in a variable", () => {
    const t5 = SCRIPT.slice(SCRIPT.indexOf("if want T5; then"), SCRIPT.indexOf("if want T6; then"));
    expect(t5.indexOf("--simulate capture-region --file tests/fixtures/images/rose-flat.png")).toBeGreaterThan(-1);
    expect(t5.indexOf("rose-flat.png")).toBeLessThan(t5.indexOf("T5 simulate kept"));
    expect(SCRIPT).not.toMatch(/FAILS=\$\(\(FAILS/);
  });
});
