// @dr DR-03, DR-10
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CliError } from "../../src/core/errors.ts";

let dir: string;
let prevState: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lw-lock-"));
  prevState = process.env.TASTE_STATE;
  process.env.TASTE_STATE = join(dir, "state");
});
afterEach(() => {
  if (prevState === undefined) delete process.env.TASTE_STATE;
  else process.env.TASTE_STATE = prevState;
  rmSync(dir, { recursive: true, force: true });
});

// The wait is read when the module loads, so each test file load gets a short one.
async function lockModule(): Promise<typeof import("../../src/core/lock.ts")> {
  process.env.TASTE_LOCK_WAIT_MS = "300";
  try {
    return await import(`../../src/core/lock.ts?${Math.random()}`);
  } finally {
    delete process.env.TASTE_LOCK_WAIT_MS;
  }
}

const keyOf = (target: string) => createHash("sha1").update(resolve(target)).digest("hex").slice(0, 20);

describe("withPathLock", () => {
  test("the lock lives under TASTE_STATE and is gone afterwards", async () => {
    const { withPathLock } = await lockModule();
    const target = join(dir, "frame.md");
    const lockDir = join(dir, "state", "locks", keyOf(target));
    let during = false;
    const out = withPathLock(target, () => {
      during = existsSync(lockDir);
      return 7;
    });
    expect(out).toBe(7);
    expect(during).toBe(true);
    expect(existsSync(lockDir)).toBe(false);
    expect(readdirSync(join(dir, "state", "locks"))).toEqual([]);
  });

  test("a lock held by a running process is waited for, then the work does not run", async () => {
    const { withPathLock } = await lockModule();
    const target = join(dir, "frame.md");
    const lockDir = join(dir, "state", "locks", keyOf(target));
    mkdirSync(lockDir, { recursive: true });
    writeFileSync(join(lockDir, "pid"), String(process.pid));
    let ran = false;
    const t0 = Date.now();
    expect(() => withPathLock(target, () => void (ran = true))).toThrow(CliError);
    expect(ran).toBe(false);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
    expect(existsSync(lockDir)).toBe(true);
  });

  test("a lock left by a dead process is taken over once it is stale", async () => {
    const { withPathLock } = await lockModule();
    const target = join(dir, "frame.md");
    const lockDir = join(dir, "state", "locks", keyOf(target));
    const dead = Bun.spawn(["true"]);
    await dead.exited;
    mkdirSync(lockDir, { recursive: true });
    writeFileSync(join(lockDir, "pid"), String(dead.pid));
    const old = new Date(Date.now() - 30_000);
    utimesSync(lockDir, old, old);
    expect(withPathLock(target, () => "ran")).toBe("ran");
  });

  test("a lock held by a dead process is not taken before it is stale", async () => {
    const { withPathLock } = await lockModule();
    const target = join(dir, "frame.md");
    const lockDir = join(dir, "state", "locks", keyOf(target));
    mkdirSync(lockDir, { recursive: true });
    expect(() => withPathLock(target, () => 1)).toThrow(/held its lock/);
  });

  test("asking again inside the same process does not wait for itself", async () => {
    const { withPathLock } = await lockModule();
    const target = join(dir, "frame.md");
    expect(withPathLock(target, () => withPathLock(target, () => "inner"))).toBe("inner");
  });
});
