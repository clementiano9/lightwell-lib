import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { CliError, EXIT } from "./errors.ts";
import { expandTilde } from "./paths.ts";

// A lock whose holder is gone is taken over after STALE_MS; one whose holder is still running (a long copy) after LIVE_STALE_MS.
const STALE_MS = 10_000;
const LIVE_STALE_MS = 300_000;
const WAIT_MS = Number(process.env.TASTE_LOCK_WAIT_MS) > 0 ? Number(process.env.TASTE_LOCK_WAIT_MS) : 30_000;
const parker = new Int32Array(new SharedArrayBuffer(4));
const heldHere = new Set<string>();

export function sleepSync(ms: number): void {
  Atomics.wait(parker, 0, 0, ms);
}

// Under TASTE_STATE when it is set, so a sandbox never writes outside its own folders. Otherwise under the user's temp
// folder, which every Lightwell process agrees on. The temp folder is also the fallback if the state folder is unwritable.
function lockRoots(): string[] {
  const tmpRoot = join(tmpdir(), `lightwell-locks-${process.getuid?.() ?? 0}`);
  const state = process.env.TASTE_STATE?.trim();
  return state ? [join(resolve(expandTilde(state)), "locks"), tmpRoot] : [tmpRoot];
}

function holderAlive(lock: string): boolean {
  try {
    const pid = Number(readFileSync(join(lock, "pid"), "utf8"));
    if (!Number.isInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function tryTakeStale(lock: string): void {
  try {
    const age = Date.now() - statSync(lock).mtimeMs;
    if (age < STALE_MS || (age < LIVE_STALE_MS && holderAlive(lock))) return;
    const aside = `${lock}.stale-${process.pid}-${Date.now()}`;
    renameSync(lock, aside);
    rmSync(aside, { recursive: true, force: true });
  } catch {
    /* another process took it first */
  }
}

function acquire(target: string): string {
  const key = createHash("sha1").update(target).digest("hex").slice(0, 20);
  let failure: unknown = null;
  for (const root of lockRoots()) {
    const lock = join(root, key);
    try {
      mkdirSync(root, { recursive: true, mode: 0o700 });
    } catch (e) {
      failure = e;
      continue;
    }
    const deadline = Date.now() + WAIT_MS;
    for (let spin = 0; ; spin++) {
      try {
        mkdirSync(lock);
        try {
          writeFileSync(join(lock, "pid"), String(process.pid));
        } catch {
          /* without a pid file the lock is only taken over by age */
        }
        return lock;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") {
          failure = e;
          break;
        }
        tryTakeStale(lock);
        if (Date.now() > deadline) {
          throw new CliError(EXIT.error, `could not write ${basename(target)}: another Lightwell process held its lock for ${WAIT_MS / 1000} s`);
        }
        sleepSync(1 + (spin % 3));
      }
    }
  }
  throw new CliError(EXIT.error, `could not take the write lock for ${basename(target)}: ${(failure as Error | null)?.message ?? "no lock folder"}`);
}

// Serialises Lightwell's own writers (CLI edits, daemon patches, captures) on one file. Outside editors do not take it,
// so callers still compare mtimes. It fails closed: if the lock cannot be had the work does not run.
export function withPathLock<T>(target: string, fn: () => T): T {
  const path = resolve(target);
  if (heldHere.has(path)) return fn();
  const lock = acquire(path);
  heldHere.add(path);
  try {
    return fn();
  } finally {
    heldHere.delete(path);
    rmSync(lock, { recursive: true, force: true });
  }
}
