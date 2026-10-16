// @dr F-37, DR-16, DR-20
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../helpers.ts";
import { hasMagick, hasVision } from "../enrich-helpers.ts";

const SEED = join(process.env.HOME ?? "", "ai-projects", "design-inspirations");
const ready = existsSync(SEED) && hasVision && hasMagick;

// The full seed run (import, enrich, rank table) lives in scripts/seed-test.ts; this wraps its notes mode.
describe.skipIf(!ready)("seed library", () => {
  test("33 files import, enrich offline, and the owner's three queries find their frames", async () => {
    const p = Bun.spawn([process.execPath, join(ROOT, "scripts", "seed-test.ts"), "--mode", "notes", "--src"], { stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    expect(err).toBe("");
    const last = out.trim().split("\n").pop();
    expect(last, out).toBe("SEED notes PASS");
    expect(code).toBe(0);
    expect(out).toContain("imported=33 skipped=1");
    expect(out).toContain("source hashes unchanged");
  }, 300_000);
});
