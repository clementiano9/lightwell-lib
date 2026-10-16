import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Paths } from "../core/paths.ts";

export interface BackupEntry {
  original: string;
  backup: string;
}

export const backupsDir = (paths: Paths): string => join(paths.state, "backups");

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

// <state>/backups/20261001T174500-123/ : a folder per install run, so two runs in one second do not collide.
export function backupStamp(now = new Date()): string {
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}T${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${pad(now.getMilliseconds(), 3)}`;
}

// Two runs in the same millisecond get -2, -3 and so on instead of sharing a folder.
function uniqueBackupDir(paths: Paths, now: Date): string {
  const base = join(backupsDir(paths), backupStamp(now));
  let dir = base;
  for (let n = 2; existsSync(dir); n++) dir = `${base}-${n}`;
  return dir;
}

// Copies each existing file into the run's folder, mirroring its absolute path. Files that do not exist yet are skipped
// (the manifest records that they did not exist, which is how an uninstall knows to delete them).
export function backupFiles(paths: Paths, files: readonly string[], now = new Date()): { dir: string; entries: BackupEntry[] } {
  const dir = uniqueBackupDir(paths, now);
  const entries: BackupEntry[] = [];
  for (const original of new Set(files)) {
    if (!existsSync(original)) continue;
    const backup = join(dir, original.replace(/^[/\\]+/, ""));
    mkdirSync(dirname(backup), { recursive: true });
    copyFileSync(original, backup);
    entries.push({ original, backup });
  }
  return { dir, entries };
}
