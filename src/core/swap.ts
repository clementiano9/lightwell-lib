import { dlopen, FFIType } from "bun:ffi";
import { randomBytes } from "node:crypto";
import { existsSync, statSync, unlinkSync, writeFileSync, type Stats } from "node:fs";
import { basename, dirname, join } from "node:path";

// What one version of a file is, without reading it: the inode plus the modification time.
export interface Identity {
  ino: number;
  mtimeMs: number;
}

export const identityOf = (st: Pick<Stats, "ino" | "mtimeMs">): Identity => ({ ino: st.ino, mtimeMs: st.mtimeMs });
export const sameIdentity = (a: Identity, b: Identity): boolean => a.ino === b.ino && a.mtimeMs === b.mtimeMs;

// Seams for tests: run something between the last check and the swap, or turn swapping off.
export const swapHooks: { beforeSwap?: () => void; disabled?: boolean } = {};

const RENAME_SWAP = 2;
type RenameX = (from: Uint8Array, to: Uint8Array, flags: number) => number;
let renamex: RenameX | null | undefined;

// macOS renamex_np with RENAME_SWAP exchanges two paths atomically. Elsewhere, or on a volume without support,
// callers fall back to a plain rename guarded by an mtime check.
function loadRenameX(): RenameX | null {
  if (renamex !== undefined) return renamex;
  renamex = null;
  if (process.platform !== "darwin" || process.env.TASTE_NO_SWAP === "1") return renamex;
  try {
    const lib = dlopen("libSystem.B.dylib", { renamex_np: { args: [FFIType.ptr, FFIType.ptr, FFIType.u32], returns: FFIType.i32 } });
    renamex = (a, b, flags) => lib.symbols.renamex_np(a, b, flags) as number;
  } catch {
    renamex = null;
  }
  return renamex;
}

const cstr = (s: string): Uint8Array => Buffer.from(s + "\0");

export function tmpPathFor(target: string): string {
  return join(dirname(target), `.${basename(target)}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`);
}

export interface SwapResult {
  // false when the platform cannot swap; the caller then renames after checking the mtime itself.
  swapped: boolean;
  // The version that was at `target` when the swap happened, now sitting at `tmp`.
  displaced?: Identity;
}

// Puts `tmp` in place of `target` and hands back what was there, so the caller can tell whether anyone wrote in between.
export function swapInto(tmp: string, target: string): SwapResult {
  const fn = swapHooks.disabled ? null : loadRenameX();
  if (!fn) return { swapped: false };
  swapHooks.beforeSwap?.();
  if (fn(cstr(tmp), cstr(target), RENAME_SWAP) === 0) return { swapped: true, displaced: identityOf(statSync(tmp)) };
  if (!existsSync(target)) throw Object.assign(new Error(`${target} no longer exists`), { code: "ENOENT" });
  renamex = null; // this volume cannot swap; stop trying
  return { swapped: false };
}

export function writeTmp(target: string, data: string | Uint8Array): { tmp: string; identity: Identity } {
  const tmp = tmpPathFor(target);
  writeFileSync(tmp, data);
  return { tmp, identity: identityOf(statSync(tmp)) };
}

export function dropTmp(tmp: string): void {
  try {
    unlinkSync(tmp);
  } catch {
    /* already gone */
  }
}

