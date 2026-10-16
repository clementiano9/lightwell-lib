import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  openSync,
  readSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";

export function sha256File(path: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      hasher.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
  return hasher.digest("hex");
}

export function sha256Bytes(data: Uint8Array | string): string {
  return new Bun.CryptoHasher("sha256").update(data).digest("hex");
}

let tmpCounter = 0;
function tmpName(target: string): string {
  return join(dirname(target), `.${basename(target)}.tmp-${process.pid}-${Date.now().toString(36)}-${tmpCounter++}`);
}

// Write then rename, so readers never see a half-written file.
export function writeFileAtomic(target: string, data: string | Uint8Array): void {
  const tmp = tmpName(target);
  try {
    writeFileSync(tmp, data);
    renameSync(tmp, target);
  } catch (e) {
    try {
      unlinkSync(tmp);
    } catch {
      /* temp already gone */
    }
    throw e;
  }
}

// Creates `target` only if it does not exist yet (no overwrite race). Returns false when it already exists.
export function writeFileExclusive(target: string, data: string | Uint8Array): boolean {
  const tmp = tmpName(target);
  writeFileSync(tmp, data);
  try {
    linkSync(tmp, target);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      /* temp already gone */
    }
  }
}

// Copy-on-write clone where the filesystem supports it, plain copy otherwise.
export function copyFileFast(src: string, dst: string): void {
  copyFileSync(src, dst, constants.COPYFILE_FICLONE);
}

export function exists(p: string): boolean {
  return existsSync(p);
}
