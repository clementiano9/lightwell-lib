import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./helpers.ts";

export const TASTE_DIST = join(ROOT, "dist", "taste");

// The compiled taste binary is built once per test run if it is not there yet.
export function ensureBuilt(): void {
  if (existsSync(TASTE_DIST)) return;
  const p = Bun.spawnSync([join(ROOT, "scripts", "build.sh")], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`scripts/build.sh failed: ${p.stderr.toString()}`);
}
