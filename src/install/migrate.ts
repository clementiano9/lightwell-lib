import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, rmdirSync, symlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";
import { sha256File, writeFileAtomic } from "../core/fsutil.ts";
import { appLockHolder } from "../daemon/info.ts";
import type { Paths } from "../core/paths.ts";
import { MD_MARKERS, TOML_MARKERS, applyBlock, installAgentsMd, recordedProjects, stripBlock, uninstallAgentsMd } from "./agents-md.ts";
import { backupStamp, backupsDir } from "./backup.ts";
import { isOurShim, parseShimTarget, refuseTranslocated, shimPath } from "./bin.ts";
import { installChrome, uninstallChrome } from "./chrome.ts";
import { installClaude, claudeTargets, uninstallClaude } from "./claude.ts";
import { installCodex, codexTargets, uninstallCodex } from "./codex.ts";
import { installCursor, cursorTargets, uninstallCursor } from "./cursor.ts";
import { uninstallFinder } from "./finder.ts";
import { installGemini, geminiTargets, uninstallGemini } from "./gemini.ts";
import { agentAppPath, launchctlFor, launchdDomain, putDefault, readDefault, uninstallHotkey } from "./hotkey.ts";
import { manifestPath, readManifest, recordKey as harnessKey, type Report } from "./manifest.ts";
import { installRaycast, uninstallRaycast } from "./raycast.ts";
import { readRecord, recordKey, storePath, type CaptureOpts, type CaptureRecord } from "./capture-common.ts";
import { readJson as readJsonFile, jsonText, writeKeepingMode } from "./merge-json.ts";
import { assertShimTarget, appTasteBin, hasShimRecord, installShim, uninstallShim } from "./shim.ts";
import { integrationStatuses } from "./status.ts";

type Env = Record<string, string | undefined>;

export interface MigrateOpts {
  paths: Paths;
  home: string;
  explicitHome: boolean;
  env: Env;
  daemonLabel: string;
  agentLabel: string;
  plistDir?: string;
  app: string;
  noLoad?: boolean;
  dryRun: boolean;
}

export interface MigrateStep {
  step: string;
  status: "done" | "would" | "skipped" | "failed";
  detail: string;
}

export interface MigrateReport {
  action: "migrate" | "rollback";
  dry_run: boolean;
  home: string;
  app_bin: string | null;
  backup_dir: string | null;
  steps: MigrateStep[];
  notes: string[];
  failures: string[];
  // Rollback only: files put back from the snapshot, and files edited since the migration where only Lightwell's own entries were undone.
  restored_files: string[];
  merged_files: string[];
}

interface FileSnap {
  path: string;
  kind: "file" | "symlink" | "none";
  backup?: string;
  mode?: number;
  link?: string;
  // What the path looked like right after the migration wrote it. Rollback restores the snapshot only while this still holds.
  after?: { kind: "file" | "symlink" | "none"; hash?: string; link?: string; copy?: string };
}

interface LaunchdEntry {
  label: string;
  plist: string;
  moved_to: string | null;
  was_loaded: boolean;
  booted_out: boolean;
}

interface Ledger {
  v: 1;
  created: string;
  home: string;
  status: "applying" | "applied" | "rolled-back";
  launchd: LaunchdEntry[];
  apps: Array<{ from: string; to: string }>;
  defaults: { domain: string; key: string; before: string | null; after: string | null } | null;
  files: FileSnap[];
  dirs: string[];
  installer_backups: string[];
  backups_root_created: boolean;
}

const LEDGER = "migrate.json";
const uidDomain = launchdDomain;
const lc = (o: Pick<MigrateOpts, "home" | "env" | "noLoad">) => launchctlFor(o.home, o.env, o.noLoad);
const isLoaded = (o: MigrateOpts, label: string): boolean => lc(o)?.(["print", `${uidDomain()}/${label}`]).code === 0;

const lexists = (p: string): boolean => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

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

function moveTree(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  try {
    renameSync(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    cpSync(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
    rmSync(from, { recursive: true, force: true });
  }
}

function snapshot(file: string, bdir: string): FileSnap {
  let st;
  try {
    st = lstatSync(file);
  } catch {
    return { path: file, kind: "none" };
  }
  if (st.isSymbolicLink()) return { path: file, kind: "symlink", link: readlinkSync(file) };
  if (!st.isFile()) throw new CliError(EXIT.conflict, `${file} is not a plain file, so migrate will not touch it`);
  const backup = join(bdir, "files", file.replace(/^[/\\]+/, ""));
  mkdirSync(dirname(backup), { recursive: true });
  copyFileSync(file, backup);
  return { path: file, kind: "file", backup, mode: st.mode & 0o7777 };
}

function restoreSnap(s: FileSnap): void {
  rmSync(s.path, { force: true });
  if (s.kind === "none") return;
  mkdirSync(dirname(s.path), { recursive: true });
  if (s.kind === "symlink") symlinkSync(s.link!, s.path);
  else {
    copyFileSync(s.backup!, s.path);
    chmodSync(s.path, s.mode!);
  }
}

function describeNow(file: string, bdir?: string): NonNullable<FileSnap["after"]> {
  let st;
  try {
    st = lstatSync(file);
  } catch {
    return { kind: "none" };
  }
  if (st.isSymbolicLink()) return { kind: "symlink", link: readlinkSync(file) };
  if (!st.isFile()) return { kind: "none" };
  const out: NonNullable<FileSnap["after"]> = { kind: "file", hash: sha256File(file) };
  if (bdir) {
    out.copy = join(bdir, "after", file.replace(/^[/\\]+/, ""));
    mkdirSync(dirname(out.copy), { recursive: true });
    copyFileSync(file, out.copy);
  }
  return out;
}

const sameState = (a: NonNullable<FileSnap["after"]>, b: NonNullable<FileSnap["after"]>): boolean => a.kind === b.kind && a.hash === b.hash && a.link === b.link;

// ---- undoing only Lightwell's own changes in a file somebody edited since ----------------------------------------------

type Any = any;
const isObj = (v: unknown): v is Record<string, Any> => typeof v === "object" && v !== null && !Array.isArray(v);
const deepEq = (x: unknown, y: unknown): boolean => sortedJson(x) === sortedJson(y);
const sortedJson = (v: Any): string => JSON.stringify(v, (_k, val) => (isObj(val) ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, val[k]])) : val));

// Path-like words (they contain a "/") that the migration wrote and the file did not have before: the new shim or app path.
// A value that still holds one of them is Lightwell's own, even if somebody edited it since.
const pathWords = (text: string): Set<string> => new Set(text.split(/[\s"',:[\]{}]+/).filter((w) => w.includes("/")));
const newPathWords = (before: string | null, after: string): string[] => {
  const old = pathWords(before ?? "");
  return [...pathWords(after)].filter((w) => !old.has(w));
};

// b: the value before the migration, a: the value the migration wrote, c: the value now. Returns what c should become
// (undefined means the key goes away). Anything the migration did not change, and anything the user changed again since, is
// left as it is, except that an entry of Lightwell's that was edited still gets its binary path (or its existence) reverted.
export function undoChanges(b: Any, a: Any, c: Any, lw: readonly string[] = []): Any {
  const mine = (v: Any): boolean => lw.length > 0 && v !== undefined && lw.some((w) => JSON.stringify(v).includes(w));
  const undo = (b: Any, a: Any, c: Any): Any => {
    if (deepEq(b, a)) return c;
    if (deepEq(c, a)) return b;
    if (b === undefined && isObj(a) && isObj(c) && Object.keys(c).every((k) => k in a) && mine(c)) return undefined;
    if (isObj(a) && isObj(c) && (isObj(b) || b === undefined)) {
      const out: Record<string, Any> = { ...c };
      const bb: Record<string, Any> = b ?? {};
      for (const key of new Set([...Object.keys(bb), ...Object.keys(a)])) {
        const r = undo(bb[key], a[key], c[key]);
        if (r === undefined) delete out[key];
        else out[key] = r;
      }
      return b === undefined && Object.keys(out).length === 0 ? undefined : out;
    }
    if (Array.isArray(a) && Array.isArray(c) && (Array.isArray(b) || b === undefined)) {
      const bb: Any[] = b ?? [];
      const added = a.filter((x) => !bb.some((y) => deepEq(x, y)));
      const removed = bb.filter((x) => !a.some((y) => deepEq(x, y)));
      const out = [...c];
      const taken = new Set<number>();
      const slot: Array<number | undefined> = added.map((ra) => {
        const i = out.findIndex((x, j) => !taken.has(j) && deepEq(x, ra));
        if (i >= 0) taken.add(i);
        return i >= 0 ? i : undefined;
      });
      // An entry of ours that was edited since no longer matches exactly; find it by the path the migration put in it.
      added.forEach((_ra, k) => {
        if (slot[k] !== undefined) return;
        const i = out.findIndex((x, j) => !taken.has(j) && mine(x));
        if (i < 0) return;
        taken.add(i);
        slot[k] = i;
        out[i] = k < removed.length ? undo(removed[k], added[k], out[i]) : DROP;
      });
      added.forEach((_ra, k) => {
        const i = slot[k];
        if (i === undefined || out[i] === DROP) return;
        if (deepEq(out[i], added[k])) out[i] = k < removed.length ? removed[k] : DROP;
      });
      const kept = out.filter((x) => x !== DROP);
      for (const rb of removed.slice(added.length)) if (!kept.some((x) => deepEq(x, rb))) kept.push(rb);
      return b === undefined && kept.length === 0 ? undefined : kept;
    }
    if (typeof b === "string" && typeof a === "string" && typeof c === "string") {
      const bt = b.split(/\s+/);
      const at = a.split(/\s+/);
      if (bt.length !== at.length) return c;
      let out = c;
      at.forEach((w, i) => {
        if (w !== bt[i] && w.includes("/")) out = out.split(w).join(bt[i]!);
      });
      return out;
    }
    return c;
  };
  return undo(b, a, c);
}
const DROP = Symbol("drop");

// The first managed block of a file, markers included, or null.
function blockOf(text: string, m: { start: RegExp; end: RegExp }): string | null {
  const lines = text.split("\n");
  const first = lines.findIndex((l) => m.start.test(l.replace(/\r$/, "")));
  if (first < 0) return null;
  const last = lines.findIndex((l, i) => i > first && m.end.test(l.replace(/\r$/, "")));
  return last < 0 ? null : lines.slice(first, last + 1).join("\n") + "\n";
}

const readText = (f: string | undefined): string | null => {
  try {
    return f ? readFileSync(f, "utf8") : null;
  } catch {
    return null;
  }
};

// The text the file should have after taking out what the migration added, "delete" when nothing but that was in it, or null
// when it cannot be done safely (then the snapshot is put back and the current file is kept in the backup folder).
function mergedText(s: FileSnap): string | "delete" | null {
  if (s.kind === "symlink") return null;
  const before = s.kind === "file" ? readText(s.backup) : null;
  const after = readText(s.after?.copy);
  const current = readText(s.path);
  if (current === null || after === null || (s.kind === "file" && before === null)) return null;
  if (s.path.endsWith(".json")) {
    try {
      const file = readJsonFile(s.path);
      const result = undoChanges(before === null ? undefined : JSON.parse(before), JSON.parse(after), file.value, newPathWords(before, after));
      if (result === undefined || (before === null && isObj(result) && Object.keys(result).length === 0)) return "delete";
      return jsonText({ value: result, indent: file.indent, trailingNewline: file.trailingNewline });
    } catch {
      return null;
    }
  }
  const markers = s.path.endsWith(".toml") ? TOML_MARKERS : s.path.endsWith(".md") ? MD_MARKERS : null;
  if (!markers) return null;
  try {
    const stripped = stripBlock(current, markers, undefined);
    if (stripped === null) return current;
    const old = before === null ? null : blockOf(before, markers);
    if (old !== null) return applyBlock(current, old, markers).text;
    return before === null && stripped.trim() === "" ? "delete" : stripped;
  } catch {
    return null;
  }
}

const saveLedger = (bdir: string, l: Ledger): void => writeFileAtomic(join(bdir, LEDGER), JSON.stringify(l, null, 2) + "\n");

function readLedger(dir: string): Ledger | null {
  try {
    const v = JSON.parse(readFileSync(join(dir, LEDGER), "utf8")) as Ledger;
    return v && v.v === 1 ? v : null;
  } catch {
    return null;
  }
}

function findLedger(paths: Paths, home: string): { ledger: Ledger; dir: string } | null {
  let names: string[] = [];
  try {
    names = readdirSync(backupsDir(paths)).sort().reverse();
  } catch {
    return null;
  }
  for (const n of names) {
    const dir = join(backupsDir(paths), n);
    const ledger = readLedger(dir);
    if (ledger && ledger.home === home && ledger.status !== "rolled-back") return { ledger, dir };
  }
  return null;
}

function readJsonObject(file: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(readFileSync(file, "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const launchdRecordFile = (paths: Paths): string => join(paths.state, "launchd-installs.json");

function recordedDaemonPlist(paths: Paths, label: string): string | null {
  const v = readJsonObject(launchdRecordFile(paths))?.[label];
  return typeof v === "string" ? v : null;
}

// ---- the plan ---------------------------------------------------------------------------------------------------------

interface Reinstall {
  name: string;
  run(bin: string, dryRun: boolean): Report;
  // Files a real run may change that a dry run cannot name until the shim exists.
  extraFiles: string[];
  // The capture installers insist that the binary they are given exists.
  needsExistingBin: boolean;
}

interface Plan {
  appBin: string;
  shimTarget: string;
  shimUnchanged: boolean;
  jobs: Array<{ label: string; plist: string; present: boolean; loaded: boolean }>;
  apps: string[];
  defaults: NonNullable<CaptureRecord["defaults"]> | null;
  hotkeyRecord: boolean;
  daemonRecord: boolean;
  reinstalls: Reinstall[];
  notes: string[];
  files: string[];
}

function captureOpts(o: MigrateOpts, bin: string, dryRun: boolean, extra: Partial<CaptureOpts> = {}): CaptureOpts {
  return { paths: o.paths, home: o.home, bin, dryRun, env: o.env, ...extra };
}

function buildReinstalls(o: MigrateOpts, notes: string[]): Reinstall[] {
  const out: Reinstall[] = [];
  const statuses = integrationStatuses(o.paths, o.explicitHome ? { home: o.home, env: o.env } : { env: o.env });
  const base = (bin: string, dryRun: boolean) => ({ paths: o.paths, bin, dryRun });
  for (const i of statuses) {
    if (i.status === "partial") {
      notes.push(`${i.harness} is only partly installed (${i.detail}), so it was left alone; run taste install ${i.harness} to finish it`);
      continue;
    }
    if (i.status === "not found") continue;
    switch (i.harness) {
      case "claude": {
        const mcpMode = readManifest(o.paths).installs[harnessKey("claude", o.home)]?.mcp_mode ?? "direct";
        out.push({ name: "claude", extraFiles: [], needsExistingBin: false, run: (bin, dry) => installClaude({ ...base(bin, dry), targets: claudeTargets(o.home, o.env, o.explicitHome), mcpMode }) });
        break;
      }
      case "codex":
        out.push({ name: "codex", extraFiles: [], needsExistingBin: false, run: (bin, dry) => installCodex({ ...base(bin, dry), targets: codexTargets(o.home, o.env, o.explicitHome) }) });
        break;
      case "gemini":
        out.push({ name: "gemini", extraFiles: [], needsExistingBin: false, run: (bin, dry) => installGemini({ ...base(bin, dry), targets: geminiTargets(o.home) }) });
        break;
      case "cursor":
        out.push({ name: "cursor", extraFiles: [], needsExistingBin: false, run: (bin, dry) => installCursor({ ...base(bin, dry), targets: cursorTargets(o.home) }) });
        break;
      case "agents-md": {
        const project = i.project;
        if (!project) break;
        if (!existsSync(project)) {
          notes.push(`${project} no longer exists, so its AGENTS.md block was left alone`);
          break;
        }
        out.push({ name: `agents-md ${project}`, extraFiles: [], needsExistingBin: false, run: (bin, dry) => installAgentsMd({ ...base(bin, dry), harnessHome: o.home, project }) });
        break;
      }
    }
  }
  const chrome = readRecord(o.paths, recordKey("chrome", o.home));
  if (chrome) {
    const wrapper = chrome.files.find((f) => basename(f.path) === "taste-native-host")?.path;
    const manifest = chrome.files.find((f) => f.path.endsWith(".json"))?.path;
    out.push({
      name: "chrome",
      extraFiles: chrome.files.map((f) => f.path),
      needsExistingBin: true,
      run: (bin, dry) => installChrome(captureOpts(o, bin, dry, { prefix: wrapper ? dirname(wrapper) : undefined, manifestDir: manifest ? dirname(manifest) : undefined })),
    });
  }
  const raycast = readRecord(o.paths, recordKey("raycast", o.home));
  if (raycast) out.push({ name: "raycast", extraFiles: raycast.files.map((f) => f.path), needsExistingBin: true, run: (bin, dry) => installRaycast(captureOpts(o, bin, dry)) });
  return out;
}

const binFor = (r: Reinstall, shim: string, target: string): string => (r.needsExistingBin && !lexists(shim) ? target : shim);

const changedFiles = (r: Report): string[] => r.changes.filter((c) => c.file !== "" && c.action !== "unchanged").map((c) => c.file);

function makePlan(o: MigrateOpts): Plan {
  const notes: string[] = [];
  const appBin = appTasteBin(o.app);
  if (!existsSync(appBin)) throw new CliError(EXIT.notFound, `Lightwell.app is not at ${o.app}. Copy it there first, or pass --app <path to Lightwell.app>.`);
  refuseTranslocated(appBin);
  const shimTarget = assertShimTarget(o.home, appBin, false);
  const shim = shimPath(o.home);
  const shimUnchanged = isOurShim(shim) && parseShimTarget(readFileSync(shim, "utf8")) === shimTarget;

  const hotkey = readRecord(o.paths, recordKey("hotkey", o.home));
  const plistOf = (label: string, recorded: string | null): string => (o.plistDir ? join(o.plistDir, `${label}.plist`) : recorded && lexists(recorded) ? recorded : join(o.home, "Library", "LaunchAgents", `${label}.plist`));
  const jobs = [
    { label: o.agentLabel, plist: plistOf(o.agentLabel, hotkey?.launchd?.plist ?? null) },
    { label: o.daemonLabel, plist: plistOf(o.daemonLabel, recordedDaemonPlist(o.paths, o.daemonLabel)) },
  ]
    .map((j) => ({ ...j, present: lexists(j.plist), loaded: isLoaded(o, j.label) }))
    .filter((j) => j.present || j.loaded);

  const apps = [...new Set([hotkey?.app, agentAppPath(o.home)].filter((a): a is string => !!a))].filter(lexists);
  const reinstalls = buildReinstalls(o, notes);

  const files = new Set<string>([manifestPath(o.paths), storePath(o.paths), join(o.paths.state, "shim-replaced-links.json"), launchdRecordFile(o.paths), shim]);
  for (const r of reinstalls) {
    for (const f of r.extraFiles) files.add(f);
    try {
      for (const f of changedFiles(r.run(binFor(r, shim, shimTarget), true))) files.add(f);
    } catch (e) {
      notes.push(`${r.name}: ${(e as Error).message}`);
    }
  }
  return { appBin, shimTarget, shimUnchanged, jobs, apps, defaults: hotkey?.defaults ?? null, hotkeyRecord: hotkey !== null, daemonRecord: recordedDaemonPlist(o.paths, o.daemonLabel) !== null, reinstalls, notes, files: [...files] };
}

function nothingToDo(o: MigrateOpts, p: Plan): boolean {
  if (p.jobs.length || p.apps.length || p.defaults || p.hotkeyRecord || p.daemonRecord || !p.shimUnchanged) return false;
  const shim = shimPath(o.home);
  return p.reinstalls.every((r) => {
    try {
      return changedFiles(r.run(binFor(r, shim, p.shimTarget), true)).length === 0;
    } catch {
      return false;
    }
  });
}

// ---- migrate legacy ---------------------------------------------------------------------------------------------------

function dropRecords(o: MigrateOpts, plan: Plan): void {
  if (plan.hotkeyRecord) {
    const store = readJsonObject(storePath(o.paths)) as { version?: number; installs?: Record<string, unknown> } | null;
    if (store?.installs) {
      delete store.installs[recordKey("hotkey", o.home)];
      if (Object.keys(store.installs).length === 0) rmSync(storePath(o.paths), { force: true });
      else writeFileAtomic(storePath(o.paths), JSON.stringify(store, null, 2) + "\n");
    }
  }
  if (plan.daemonRecord) {
    const rec = readJsonObject(launchdRecordFile(o.paths));
    if (rec) {
      delete rec[o.daemonLabel];
      if (Object.keys(rec).length === 0) rmSync(launchdRecordFile(o.paths), { force: true });
      else writeFileAtomic(launchdRecordFile(o.paths), JSON.stringify(rec, null, 1) + "\n");
    }
  }
}

function bootout(o: MigrateOpts, label: string): void {
  const f = lc(o);
  if (!f) return;
  f(["bootout", `${uidDomain()}/${label}`]);
  for (let i = 0; i < 30 && isLoaded(o, label); i++) Bun.sleepSync(100);
  if (isLoaded(o, label)) throw new CliError(EXIT.error, `${label} is still loaded after bootout`);
}

function bootstrap(o: MigrateOpts, plist: string): string | null {
  const f = lc(o);
  if (!f) return null;
  let r = f(["bootstrap", uidDomain(), plist]);
  if (r.code !== 0) {
    Bun.sleepSync(400);
    r = f(["bootstrap", uidDomain(), plist]);
  }
  return r.code === 0 ? null : r.out;
}

export function migrateLegacy(o: MigrateOpts): MigrateReport {
  const plan = makePlan(o);
  const shim = shimPath(o.home);
  const report: MigrateReport = { action: "migrate", dry_run: o.dryRun, home: o.home, app_bin: plan.appBin, backup_dir: null, steps: [], notes: plan.notes, failures: [], restored_files: [], merged_files: [] };
  const push = (step: string, detail: string, status: MigrateStep["status"] = o.dryRun ? "would" : "done"): void => void report.steps.push({ step, status, detail });

  if (nothingToDo(o, plan)) {
    push("check", "nothing to migrate: no legacy jobs, the shim already runs Lightwell.app and every integration already points at it", "skipped");
    return report;
  }
  push("check", `Lightwell.app found, shim target ${plan.shimTarget}`, "done");

  let bdir = "";
  let ledger: Ledger | null = null;
  if (!o.dryRun) {
    const root = backupsDir(o.paths);
    let stamp = backupStamp();
    while (existsSync(join(root, stamp))) stamp += "-1";
    bdir = join(root, stamp);
    const dirs: string[] = [];
    for (const f of plan.files) {
      if (lexists(f)) continue;
      const top = topMissingAncestor(dirname(f));
      if (top && !dirs.includes(top)) dirs.push(top);
    }
    ledger = { v: 1, created: new Date().toISOString(), home: o.home, status: "applying", launchd: [], apps: [], defaults: null, files: [], dirs, installer_backups: [], backups_root_created: !existsSync(root) };
    mkdirSync(bdir, { recursive: true });
    try {
      ledger.files = plan.files.map((f) => snapshot(f, bdir));
    } catch (e) {
      rmSync(bdir, { recursive: true, force: true });
      if (ledger.backups_root_created) rmdirQuiet(root);
      throw e;
    }
    ledger.launchd = plan.jobs.map((j) => ({ label: j.label, plist: j.plist, moved_to: null, was_loaded: j.loaded, booted_out: false }));
    saveLedger(bdir, ledger);
    report.backup_dir = bdir;
  }
  push("back up", o.dryRun ? `would copy ${plan.files.length} paths that may change into ${backupsDir(o.paths)}/<timestamp>` : `${bdir}`);

  try {
    for (const j of plan.jobs) {
      if (!j.loaded) {
        push(`boot out ${j.label}`, "not loaded", "skipped");
        continue;
      }
      if (!o.dryRun) {
        bootout(o, j.label);
        ledger!.launchd.find((e) => e.label === j.label)!.booted_out = true;
        saveLedger(bdir, ledger!);
      }
      push(`boot out ${j.label}`, "stopped the job");
    }
    for (const j of plan.jobs) {
      if (!j.present) continue;
      if (!o.dryRun) {
        const to = join(bdir, "launchd", `${j.label}.plist`);
        moveTree(j.plist, to);
        ledger!.launchd.find((e) => e.label === j.label)!.moved_to = to;
        saveLedger(bdir, ledger!);
      }
      push(`move ${j.label}.plist`, o.dryRun ? `${j.plist} to the backup folder` : `${j.plist} to ${join(bdir, "launchd")}`);
    }
    plan.apps.forEach((app, i) => {
      if (!o.dryRun) {
        const to = join(bdir, "apps", i === 0 ? basename(app) : `${i}-${basename(app)}`);
        moveTree(app, to);
        ledger!.apps.push({ from: app, to });
        saveLedger(bdir, ledger!);
      }
      push(`move ${basename(app)}`, `${app} to the backup folder`);
    });
    if (plan.defaults) {
      const d = plan.defaults;
      if (!o.dryRun) {
        ledger!.defaults = { domain: d.domain, key: d.key, before: readDefault(d.domain, d.key), after: d.old };
        saveLedger(bdir, ledger!);
        putDefault(d.domain, d.key, d.old);
      }
      push("restore screenshot location", d.old === null ? `remove ${d.domain} ${d.key}` : `${d.domain} ${d.key} back to ${d.old}`);
    }
    if (plan.hotkeyRecord || plan.daemonRecord) {
      if (!o.dryRun) dropRecords(o, plan);
      push("forget legacy install records", [plan.hotkeyRecord ? "hotkey" : "", plan.daemonRecord ? "daemon launchd" : ""].filter(Boolean).join(", "));
    }

    const shimReport = installShim({ paths: o.paths, home: o.home, target: plan.shimTarget, dryRun: o.dryRun });
    if (!o.dryRun && shimReport.backup_dir) ledger!.installer_backups.push(shimReport.backup_dir);
    push("point the shim", `${shim} runs ${plan.shimTarget}`);

    for (const r of plan.reinstalls) {
      try {
        const rep = r.run(binFor(r, shim, plan.shimTarget), o.dryRun);
        if (!o.dryRun && rep.backup_dir) ledger!.installer_backups.push(rep.backup_dir);
        const n = changedFiles(rep).length;
        push(`re-run install ${r.name}`, n === 0 ? "already points at the shim" : `${n} file${n === 1 ? "" : "s"} ${o.dryRun ? "would change" : "updated"}`);
      } catch (e) {
        if (!(e instanceof CliError)) throw e;
        report.failures.push(`${r.name}: ${e.message}`);
        push(`re-run install ${r.name}`, e.message, "failed");
      }
      if (!o.dryRun) saveLedger(bdir, ledger!);
    }
    if (!o.dryRun) {
      for (const f of ledger!.files) f.after = describeNow(f.path, bdir);
      ledger!.status = "applied";
      saveLedger(bdir, ledger!);
    }
  } catch (e) {
    if (o.dryRun || !ledger) throw e;
    const problems = rollbackLedger(o, ledger, bdir).problems;
    const why = (e as Error).message;
    throw new CliError(e instanceof CliError ? e.code : EXIT.error, `migration failed and was rolled back (${why})${problems.length ? `; the rollback itself had problems: ${problems.join("; ")}` : ""}`);
  }
  return report;
}

function rmdirQuiet(dir: string): void {
  try {
    rmdirSync(dir);
  } catch {
    /* not empty */
  }
}

// ---- rollback ---------------------------------------------------------------------------------------------------------

interface RollbackOutcome {
  problems: string[];
  restored: string[];
  merged: string[];
  // Copies of files that had changed since the migration; the backup folder is never deleted while there is one.
  copies: string[];
}

// Undoes every step recorded in the ledger, newest first. A file nobody touched since the migration is put back whole. A file
// that changed since (Claude Code rewrites ~/.claude.json all the time) is copied into the backup folder first, and only
// Lightwell's own entries are taken out of it. Returns the problems it could not fix; the backup folder is kept when there are any.
function rollbackLedger(o: MigrateOpts, ledger: Ledger, bdir: string, steps: MigrateStep[] = []): RollbackOutcome {
  const out: RollbackOutcome = { problems: [], restored: [], merged: [], copies: [] };
  const attempt = (step: string, detail: string, fn: () => void): void => {
    try {
      fn();
      steps.push({ step, status: "done", detail });
    } catch (e) {
      out.problems.push(`${step}: ${(e as Error).message}`);
      steps.push({ step, status: "failed", detail: (e as Error).message });
    }
  };

  for (const s of [...ledger.files].reverse()) {
    const step = `restore ${basename(s.path)}`;
    try {
      const now = describeNow(s.path);
      if (!s.after || sameState(now, s.after) || now.kind === "none") {
        restoreSnap(s);
        out.restored.push(s.path);
        steps.push({ step, status: "done", detail: `${s.path} put back from the snapshot` });
        continue;
      }
      const copy = join(bdir, "current", s.path.replace(/^[/\\]+/, ""));
      mkdirSync(dirname(copy), { recursive: true });
      if (now.kind === "file") {
        copyFileSync(s.path, copy);
        out.copies.push(copy);
      }
      const text = now.kind === "file" ? mergedText(s) : null;
      if (text === null) {
        restoreSnap(s);
        out.restored.push(s.path);
        steps.push({ step, status: "done", detail: `${s.path} changed since the migration and could not be merged, so the snapshot was put back; the file as it was is in ${copy}` });
      } else {
        if (text === "delete") rmSync(s.path, { force: true });
        else writeKeepingMode(s.path, text);
        out.merged.push(s.path);
        steps.push({ step, status: "done", detail: `${s.path} changed since the migration, so only Lightwell's own entries were undone; the file as it was is in ${copy}` });
      }
    } catch (e) {
      out.problems.push(`${step}: ${(e as Error).message}`);
      steps.push({ step, status: "failed", detail: (e as Error).message });
    }
  }
  if (ledger.defaults) {
    const d = ledger.defaults;
    attempt("put the screenshot location back", `${d.domain} ${d.key}`, () => putDefault(d.domain, d.key, d.before));
  }
  for (const a of [...ledger.apps].reverse()) {
    attempt(`move ${basename(a.from)} back`, a.from, () => {
      if (!lexists(a.to)) return;
      if (lexists(a.from)) throw new CliError(EXIT.conflict, `${a.from} exists again, so the saved copy stays in ${a.to}`);
      moveTree(a.to, a.from);
    });
  }
  for (const j of [...ledger.launchd].reverse()) {
    if (j.moved_to) {
      attempt(`move ${j.label}.plist back`, j.plist, () => {
        if (!lexists(j.moved_to!)) return;
        if (lexists(j.plist)) throw new CliError(EXIT.conflict, `${j.plist} exists again, so the saved copy stays in ${j.moved_to}`);
        moveTree(j.moved_to!, j.plist);
      });
    }
  }
  for (const j of [...ledger.launchd].reverse()) {
    if (!j.booted_out) continue;
    attempt(`load ${j.label} again`, j.plist, () => {
      const err = bootstrap(o, j.plist);
      if (err) throw new CliError(EXIT.error, err);
    });
  }
  for (const d of ledger.dirs) removeEmptyTree(d);
  if (out.problems.length === 0 && out.copies.length === 0) {
    for (const b of ledger.installer_backups) attempt("remove an install backup made by the migration", b, () => rmSync(b, { recursive: true, force: true }));
    rmSync(bdir, { recursive: true, force: true });
    if (ledger.backups_root_created) rmdirQuiet(backupsDir(o.paths));
  } else if (out.problems.length === 0) {
    ledger.status = "rolled-back";
    saveLedger(bdir, ledger);
  }
  return out;
}

export function rollbackLegacy(o: Omit<MigrateOpts, "dryRun" | "app">): MigrateReport {
  const found = findLedger(o.paths, o.home);
  if (!found) throw new CliError(EXIT.notFound, `no migration to roll back for ${o.home}`);
  const holder = appLockHolder(o.paths);
  if (holder !== null) throw new CliError(EXIT.conflict, `Lightwell.app is running (process ${holder}). Quit it, then run this again.`);
  const report: MigrateReport = { action: "rollback", dry_run: false, home: o.home, app_bin: null, backup_dir: found.dir, steps: [], notes: [], failures: [], restored_files: [], merged_files: [] };
  const res = rollbackLedger({ ...o, app: "", dryRun: false }, found.ledger, found.dir, report.steps);
  report.failures = res.problems;
  report.restored_files = res.restored;
  report.merged_files = res.merged;
  if (res.problems.length) report.notes.push(`some steps failed, so ${found.dir} was kept; fix them by hand using the files there`);
  if (res.copies.length) report.notes.push(`${res.copies.length} file${res.copies.length === 1 ? " was" : "s were"} edited since the migration (${res.merged.length} merged, ${res.copies.length - res.merged.length} put back from the snapshot); the files as they were are kept in ${join(found.dir, "current")}`);
  return report;
}

// ---- uninstall everything ---------------------------------------------------------------------------------------------

export interface EverythingOpts {
  paths: Paths;
  home: string;
  explicitHome: boolean;
  env: Env;
  dryRun: boolean;
}

export interface EverythingResult {
  reports: Report[];
  failures: Array<{ error: string; code: number }>;
}

// `uninstall all` (every harness, the recorded AGENTS.md projects), then every capture client with a record, then the shim.
export function uninstallEverything(o: EverythingOpts): EverythingResult {
  const base = { paths: o.paths, bin: "", dryRun: o.dryRun };
  const capture = (extra: Partial<CaptureOpts> = {}): CaptureOpts => ({ paths: o.paths, home: o.home, dryRun: o.dryRun, env: o.env, ...extra });
  const jobs: Array<() => Report> = [
    () => uninstallClaude({ ...base, targets: claudeTargets(o.home, o.env, o.explicitHome) }),
    () => uninstallCodex({ ...base, targets: codexTargets(o.home, o.env, o.explicitHome) }),
    () => uninstallGemini({ ...base, targets: geminiTargets(o.home) }),
    () => uninstallCursor({ ...base, targets: cursorTargets(o.home) }),
  ];
  for (const project of recordedProjects(o.paths, o.home)) jobs.push(() => uninstallAgentsMd({ ...base, harnessHome: o.home, project }));
  const has = (t: string): boolean => readRecord(o.paths, recordKey(t, o.home)) !== null;
  if (has("chrome")) jobs.push(() => uninstallChrome(capture()));
  if (has("raycast")) jobs.push(() => uninstallRaycast(capture()));
  if (has("finder")) jobs.push(() => uninstallFinder(capture()));
  if (has("hotkey") || lexists(agentAppPath(o.home))) jobs.push(() => uninstallHotkey(capture()));
  if (hasShimRecord(o.paths, o.home) || lexists(shimPath(o.home))) jobs.push(() => uninstallShim({ paths: o.paths, home: o.home, dryRun: o.dryRun }));

  const result: EverythingResult = { reports: [], failures: [] };
  for (const job of jobs) {
    try {
      result.reports.push(job());
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      result.failures.push({ error: e.message, code: e.code });
    }
  }
  return result;
}
