import { existsSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";
import { isoLocal } from "../core/ids.ts";
import type { Paths } from "../core/paths.ts";
import { backupFiles } from "./backup.ts";
import { dropInstall, readManifest, recordKey, saveInstall, type FileRecord, type InstallRecord, type Report } from "./manifest.ts";
import { jsonText, readJson, unifiedDiff, writeKeepingMode, type Json } from "./merge-json.ts";

export const shellQuote = (s: string): string => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

export const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export const union = (a: readonly string[], b: readonly string[]): string[] => [...new Set([...a, ...b])];

// One file an install or uninstall wants to change. `after: null` deletes the file.
export interface Edit {
  file: string;
  before: string | null;
  after: string | null;
  detail?: string;
  // Containers (lists, objects) this edit created inside an existing JSON file.
  created?: string[];
  // Text put in front of a managed block, or the line appended to a file.
  added?: string;
}

export interface RunOptions {
  paths: Paths;
  target: string;
  // The home folder whose configs are edited; folders the install created are pruned up to (not including) it.
  home: string;
  bin: string;
  dryRun: boolean;
  now?: Date;
  // For installs keyed by a project folder (agents-md, where `home` is the project): the harness home that was in effect.
  via?: string;
}

const readText = (file: string): string | null => (existsSync(file) ? readFileSync(file, "utf8") : null);

// Folders that only held a deleted file go away with it, but only while they are empty.
function pruneEmptyDirs(from: string, stopAt: string): void {
  for (let d = from; d !== stopAt && d.startsWith(stopAt) && d.length > stopAt.length; d = dirname(d)) {
    try {
      rmdirSync(d);
    } catch {
      return;
    }
  }
}

function newReport(o: RunOptions, action: "install" | "uninstall"): Report {
  return { target: o.target, action, dry_run: o.dryRun, home: o.home, bin: o.bin, mcp_mode: null, changes: [], backup_dir: null, notes: [], diff: "" };
}

function describe(report: Report, edits: Edit[]): Edit[] {
  const changed: Edit[] = [];
  const diffs: string[] = [];
  for (const e of edits) {
    if (e.before === e.after) {
      report.changes.push({ file: e.file, action: "unchanged" });
      continue;
    }
    changed.push(e);
    const action = e.after === null ? "delete" : e.before === null ? "create" : "update";
    report.changes.push({ file: e.file, action, ...(e.detail ? { detail: e.detail } : {}) });
    diffs.push(unifiedDiff(e.before, e.after ?? "", e.file, e.file));
  }
  report.diff = diffs.join("");
  return changed;
}

export function runInstall(o: RunOptions, edits: Edit[], notes: string[] = []): Report {
  const key = recordKey(o.target, o.home);
  const prev = readManifest(o.paths).installs[key];
  const report = newReport(o, "install");
  report.notes.push(...notes);
  const changed = describe(report, edits);
  if (o.dryRun) return report;

  const backup = backupFiles(o.paths, changed.filter((e) => e.before !== null).map((e) => e.file), o.now);
  if (backup.entries.length) report.backup_dir = backup.dir;
  for (const e of changed) writeKeepingMode(e.file, e.after!);

  if (changed.length === 0 && prev) return report;
  const prevFile = (file: string): FileRecord | undefined => prev?.files.find((f) => f.path === file);
  const files: FileRecord[] = edits.map((e) => {
    const p = prevFile(e.file);
    const added = e.added ?? p?.added;
    return {
      path: e.file,
      created_file: p ? p.created_file : e.before === null,
      created: union(p?.created ?? [], e.created ?? []),
      backup: p?.backup ?? backup.entries.find((b) => b.original === e.file)?.backup ?? null,
      ...(added !== undefined ? { added } : {}),
    };
  });
  const record: InstallRecord = { home: o.home, ...(o.via ? { via: o.via } : {}), bin: o.bin, installed_at: isoLocal(o.now ?? new Date()), mcp_mode: null, files };
  saveInstall(o.paths, key, record);
  return report;
}

export function runUninstall(o: RunOptions, edits: Edit[], notes: string[] = []): Report {
  const key = recordKey(o.target, o.home);
  const report = newReport(o, "uninstall");
  report.notes.push(...notes);
  const changed = describe(report, edits);
  if (o.dryRun) return report;

  const backup = backupFiles(o.paths, changed.filter((e) => e.before !== null).map((e) => e.file), o.now);
  if (backup.entries.length) report.backup_dir = backup.dir;
  for (const e of changed) {
    if (e.after === null) {
      unlinkSync(e.file);
      pruneEmptyDirs(dirname(e.file), o.home);
    } else writeKeepingMode(e.file, e.after);
  }
  dropInstall(o.paths, key);
  return report;
}

// ---- JSON edits ------------------------------------------------------------------------------------------------

// Installs by letting `mutate` change a copy of the parsed file; it returns the containers it created.
export function jsonInstallEdit(file: string, detail: string, mutate: (value: Json) => string[]): Edit {
  const f = readJson(file);
  const next = structuredClone(f.value);
  const created = mutate(next);
  const changed = !f.exists || JSON.stringify(f.value) !== JSON.stringify(next);
  return { file, before: f.raw, after: changed ? jsonText({ value: next, indent: f.indent, trailingNewline: f.trailingNewline }) : f.raw, detail, created };
}

// Uninstalls by letting `mutate` take our entries out and return how many it removed. A file the install created and that is
// empty again is deleted; a file whose content equals the pre-install copy goes back to those exact bytes.
export function jsonUninstallEdit(file: string, detail: string, rec: FileRecord | undefined, mutate: (value: Json, created: string[] | undefined) => number): Edit {
  const f = readJson(file);
  if (!f.exists) return { file, before: null, after: null };
  const next = structuredClone(f.value);
  const removed = mutate(next, rec?.created);
  if (removed === 0) return { file, before: f.raw, after: f.raw };
  if (Object.keys(next).length === 0 && (rec ? rec.created_file : false)) return { file, before: f.raw, after: null, detail };
  const original = rec && !rec.created_file && rec.backup ? readText(rec.backup) : null;
  if (original !== null) {
    try {
      if (JSON.stringify(JSON.parse(original)) === JSON.stringify(next)) return { file, before: f.raw, after: original, detail };
    } catch {
      /* the saved copy is not JSON: fall through to the re-serialised text */
    }
  }
  return { file, before: f.raw, after: jsonText({ value: next, indent: f.indent, trailingNewline: f.trailingNewline }), detail };
}

// The mcpServers entry shared by Gemini CLI and Cursor.
export function upsertMcpServer(value: Json, name: string, entry: Json, file: string): string[] {
  const created: string[] = [];
  if (value.mcpServers === undefined) {
    value.mcpServers = {};
    created.push("mcpServers");
  } else if (!isObj(value.mcpServers)) {
    throw new CliError(EXIT.invalid, `\`mcpServers\` in ${file} is not an object; it was not touched`);
  }
  value.mcpServers[name] = entry;
  return created;
}

export function removeMcpServer(value: Json, name: string, created: string[] | undefined): number {
  if (!isObj(value.mcpServers) || !(name in value.mcpServers)) return 0;
  delete value.mcpServers[name];
  if (Object.keys(value.mcpServers).length === 0 && (created ? created.includes("mcpServers") : true)) delete value.mcpServers;
  return 1;
}
