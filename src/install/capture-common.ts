import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "../core/fsutil.ts";
import type { Paths } from "../core/paths.ts";
import { backupFiles } from "./backup.ts";
import type { Change, Report } from "./manifest.ts";

// What the capture installers (chrome, hotkey, raycast, finder) changed, so uninstall undoes exactly that.
// Kept in its own file next to install-manifest.json so it never depends on the harness installers' format.
export interface CaptureFile {
  path: string;
  created_file: boolean;
  backup: string | null;
}

export interface DefaultsChange {
  domain: string;
  key: string;
  // The value before the install, or null when the key did not exist.
  old: string | null;
}

export interface CaptureRecord {
  home: string;
  bin: string;
  installed_at: string;
  files: CaptureFile[];
  // Folders the install created; removed on uninstall when they are empty again.
  dirs: string[];
  defaults?: DefaultsChange;
  // A copied application bundle (a folder), removed whole on uninstall.
  app?: string;
  launchd?: { label: string; plist: string; loaded: boolean };
}

interface Store {
  version: 1;
  installs: Record<string, CaptureRecord>;
}

export const storePath = (paths: Paths): string => join(paths.state, "install-capture.json");

function readStore(paths: Paths): Store {
  try {
    const v = JSON.parse(readFileSync(storePath(paths), "utf8")) as Store;
    if (v && v.version === 1 && v.installs) return v;
  } catch {
    /* a missing store means nothing was installed through it */
  }
  return { version: 1, installs: {} };
}

export const recordKey = (target: string, home: string): string => `${target}:${home}`;
export const readRecord = (paths: Paths, key: string): CaptureRecord | null => readStore(paths).installs[key] ?? null;

function saveRecord(paths: Paths, key: string, rec: CaptureRecord | null): void {
  const s = readStore(paths);
  if (rec) s.installs[key] = rec;
  else delete s.installs[key];
  if (Object.keys(s.installs).length === 0) {
    rmSync(storePath(paths), { force: true });
    return;
  }
  mkdirSync(paths.state, { recursive: true });
  writeFileAtomic(storePath(paths), JSON.stringify(s, null, 2) + "\n");
}

const same = (a: Uint8Array | string, b: Uint8Array | string): boolean => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

function topMissingAncestor(dir: string): string | null {
  let cur = dir;
  let top: string | null = null;
  while (!existsSync(cur)) {
    top = cur;
    const up = dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return top;
}

const diffOf = (path: string, before: string | null, after: string): string => {
  const lines = after.split("\n").map((l) => `+${l}`);
  return `--- ${before === null ? "/dev/null" : path}\n+++ ${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.join("\n")}\n`;
};

// Collects the file operations of one install or uninstall run. With dryRun nothing is written and the report says what would be.
export class Session {
  readonly changes: Change[] = [];
  readonly notes: string[] = [];
  private diff = "";
  private backupDir: string | null = null;
  readonly record: CaptureRecord;
  private readonly key: string;

  constructor(
    readonly target: string,
    readonly action: "install" | "uninstall",
    readonly paths: Paths,
    readonly home: string,
    readonly bin: string,
    readonly dryRun: boolean,
  ) {
    this.key = recordKey(target, home);
    this.record = readRecord(paths, this.key) ?? { home, bin, installed_at: new Date().toISOString(), files: [], dirs: [] };
    this.record.bin = bin;
  }

  get hasRecord(): boolean {
    return readRecord(this.paths, this.key) !== null;
  }

  write(path: string, content: string | Uint8Array, mode = 0o644): void {
    const exists = existsSync(path);
    if (exists && same(readFileSync(path), content)) {
      this.changes.push({ file: path, action: "unchanged" });
      return;
    }
    this.changes.push({ file: path, action: exists ? "update" : "create" });
    if (typeof content === "string") this.diff += diffOf(path, exists ? "x" : null, content);
    else this.diff += `--- ${exists ? path : "/dev/null"}\n+++ ${path}\n@@ binary ${content.length} bytes @@\n`;
    if (this.dryRun) return;
    let entry = this.record.files.find((f) => f.path === path);
    if (!entry) {
      let backup: string | null = null;
      if (exists) {
        const b = backupFiles(this.paths, [path]);
        this.backupDir ??= b.dir;
        backup = b.entries[0]?.backup ?? null;
      }
      entry = { path, created_file: !exists, backup };
      this.record.files.push(entry);
    }
    const dir = dirname(path);
    this.trackDir(dir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path, content, { mode });
    chmodSync(path, mode);
  }

  // Undo for one file: delete what the install created, put the original back over what it replaced.
  restore(path: string): void {
    const entry = this.record.files.find((f) => f.path === path);
    if (!existsSync(path) && !entry?.backup) {
      this.changes.push({ file: path, action: "unchanged" });
      return;
    }
    if (entry && !entry.created_file && entry.backup && existsSync(entry.backup)) {
      this.changes.push({ file: path, action: "update", detail: "original restored" });
      if (!this.dryRun) copyFileSync(entry.backup, path);
      return;
    }
    this.changes.push({ file: path, action: "delete" });
    if (!this.dryRun) rmSync(path, { force: true });
  }

  // Remember the topmost folder this run is about to create, so uninstall can remove it again when it is empty.
  trackDir(dir: string): void {
    const top = topMissingAncestor(dir);
    if (top && !this.record.dirs.includes(top)) this.record.dirs.push(top);
  }

  command(detail: string): void {
    this.changes.push({ file: "", action: "command", detail });
  }

  note(text: string): void {
    this.notes.push(text);
  }

  commit(extra: Partial<CaptureRecord> = {}): void {
    if (this.dryRun) return;
    Object.assign(this.record, extra);
    saveRecord(this.paths, this.key, this.record);
  }

  // After an uninstall: forget the record and remove folders the install created if they are empty again.
  forget(): void {
    if (this.dryRun) return;
    for (const dir of [...this.record.dirs].sort((a, b) => b.length - a.length)) removeEmptyTree(dir);
    saveRecord(this.paths, this.key, null);
  }

  report(): Report {
    return {
      target: this.target,
      action: this.action,
      dry_run: this.dryRun,
      home: this.home,
      bin: this.bin,
      mcp_mode: null,
      changes: this.changes,
      backup_dir: this.backupDir,
      notes: this.notes,
      diff: this.diff,
    };
  }
}

function removeEmptyTree(dir: string): void {
  try {
    for (const name of readdirSync(dir)) {
      if (name === ".DS_Store") rmSync(join(dir, name), { force: true });
      else removeEmptyTree(join(dir, name));
    }
    rmdirSync(dir);
  } catch {
    /* not empty or already gone */
  }
}

export interface CaptureOpts {
  paths: Paths;
  home: string;
  bin?: string;
  prefix?: string;
  dryRun: boolean;
  env: Record<string, string | undefined>;
  manifestDir?: string;
  browser?: string;
  bakeEnv?: boolean;
  noLoad?: boolean;
  label?: string;
  plistDir?: string;
}

export const shq = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;
