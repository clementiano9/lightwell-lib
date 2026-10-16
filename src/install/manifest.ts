import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/fsutil.ts";
import type { Paths } from "../core/paths.ts";

// What `taste install <target>` changed, so `taste uninstall <target>` can undo exactly that (PRD 5.17).
export interface FileRecord {
  path: string;
  // The file did not exist before the install; uninstall deletes it again.
  created_file: boolean;
  // Containers (lists, objects) the install created inside an existing JSON file, as dotted paths.
  created: string[];
  // Where the pre-install copy lives, when there was one.
  backup: string | null;
  // Text the install put in front of a managed block (a separating blank line) or appended as a line; uninstall takes exactly that out.
  added?: string;
}

export interface InstallRecord {
  home: string;
  // For installs keyed by a project folder: the harness home that was in effect, so `uninstall all` finds them again.
  via?: string;
  bin: string;
  installed_at: string;
  mcp_mode: "cli" | "direct" | null;
  files: FileRecord[];
}

export interface InstallManifest {
  version: 1;
  installs: Record<string, InstallRecord>;
}

export const manifestPath = (paths: Paths): string => join(paths.state, "install-manifest.json");

export function readManifest(paths: Paths): InstallManifest {
  try {
    const v = JSON.parse(readFileSync(manifestPath(paths), "utf8")) as InstallManifest;
    if (v && v.version === 1 && typeof v.installs === "object" && v.installs) return v;
  } catch {
    /* a missing or damaged manifest is treated as empty: uninstall also works from the file contents alone */
  }
  return { version: 1, installs: {} };
}

// Keyed by target and home, so installs into a test home never shadow the real one.
export const recordKey = (target: string, home: string): string => `${target}:${home}`;

export function saveInstall(paths: Paths, key: string, rec: InstallRecord): void {
  const m = readManifest(paths);
  m.installs[key] = rec;
  mkdirSync(paths.state, { recursive: true });
  writeFileAtomic(manifestPath(paths), JSON.stringify(m, null, 2) + "\n");
}

export function dropInstall(paths: Paths, key: string): void {
  const m = readManifest(paths);
  delete m.installs[key];
  if (Object.keys(m.installs).length === 0) {
    if (existsSync(manifestPath(paths))) unlinkSync(manifestPath(paths));
    return;
  }
  writeFileAtomic(manifestPath(paths), JSON.stringify(m, null, 2) + "\n");
}

// What an installer or uninstaller did (or, with --dry-run, would do), printed by `taste install` and `taste uninstall`.
export interface Change {
  file: string;
  action: "create" | "update" | "delete" | "unchanged" | "command";
  detail?: string;
}

export interface Report {
  target: string;
  action: "install" | "uninstall";
  dry_run: boolean;
  home: string;
  bin: string;
  mcp_mode: "cli" | "direct" | null;
  changes: Change[];
  backup_dir: string | null;
  notes: string[];
  diff: string;
}
