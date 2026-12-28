import type { Database } from "bun:sqlite";
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { openDb } from "../cache/db.ts";
import { CliError, EXIT } from "../core/errors.ts";
import { writeDerived } from "../core/derived.ts";
import { parseFrameText } from "../core/frame.ts";
import { cloudChoice, groupCloud, wantsCloud } from "../core/group-cloud.ts";
import { framesDir, type Paths } from "../core/paths.ts";
import { ENRICH_VERSION } from "../core/schema.ts";
import { newCounter, type NetCounter } from "../net/fetch.ts";
import { hasVector } from "../search/vectors.ts";
import { STAGE_ORDER, type Env } from "./context.ts";
import { RETRIABLE_SKIP, enrichFrame, type EnrichReport } from "./pipeline.ts";

// normal: frames that never finished (new, crashed, outdated). missing: also stages that were skipped for a missing tool or failed.
export type PendingMode = "normal" | "missing";

export interface Pending {
  file: string;
  rel: string;
  captured_at: string;
  force: string[];
}

const lockPath = (p: Paths) => join(p.state, "enrich.lock");

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

// One heavy worker at a time (PRD 5.10): a second drain fails fast instead of doubling the load.
export function acquireLock(paths: Paths): () => void {
  mkdirSync(paths.state, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(lockPath(paths), "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => rmSync(lockPath(paths), { force: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const pid = Number(readFileSync(lockPath(paths), "utf8").trim());
      if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && alive(pid)) throw new CliError(EXIT.conflict, `another enrichment run is active (pid ${pid})`);
      rmSync(lockPath(paths), { force: true });
    }
  }
  throw new CliError(EXIT.conflict, "could not take the enrichment lock");
}

function stageStatuses(line: string): Record<string, string> {
  const inner = /stages: \{(.*)\}\}\s*$/.exec(line)?.[1] ?? "";
  const out: Record<string, string> = {};
  for (const m of inner.matchAll(/([a-z]+): ("[^"]*"|[^,}]*)/g)) out[m[1]!] = m[2]!.replace(/^"|"$/g, "").trim();
  return out;
}

// Reads only the `enrich:` line of each frame, so scanning thousands of frames does not parse them.
export function findPending(paths: Paths, mode: PendingMode, opts: { version?: number; db?: Database } = {}): Pending[] {
  const version = opts.version ?? ENRICH_VERSION;
  const dir = framesDir(paths);
  let names: string[];
  try {
    names = readdirSync(dir).filter((f) => f.endsWith(".md") && !f.startsWith(".")).sort();
  } catch {
    return [];
  }
  const out: Pending[] = [];
  const groups = groupCloud(paths);
  for (const name of names) {
    let raw: string;
    try {
      raw = readFileSync(join(dir, name), "utf8");
    } catch {
      continue;
    }
    const end = raw.indexOf("\n---", 4);
    const head = end === -1 ? raw : raw.slice(0, end);
    const line = /^enrich: (.*)$/m.exec(head)?.[1] ?? "";
    const captured = /^captured_at: (.*)$/m.exec(head)?.[1]?.trim() ?? "";
    const item: Pending = { file: join(dir, name), rel: `frames/${name}`, captured_at: captured, force: [] };
    const ver = /version: (\d+)/.exec(line)?.[1];
    const statuses = stageStatuses(line);
    let cloud = /^cloud: on$/m.test(head);
    if (groups.size && end !== -1) {
      try {
        cloud = wantsCloud(cloudChoice(groups, parseFrameText(raw).fm));
      } catch {
        cloud = false;
      }
    }
    const plan = [...STAGE_ORDER, ...(cloud ? ["cloud"] : [])];
    let pending = ver === undefined || Number(ver) !== version || plan.some((s) => statuses[s] === undefined);
    if (!pending && mode === "missing") {
      pending = Object.values(statuses).some((v) => v.startsWith("error:") || RETRIABLE_SKIP.test(v));
      const uid = /^uid: (\S+)/m.exec(head)?.[1];
      if (!pending && opts.db && uid && statuses.vector === "ok" && !hasVector(opts.db, uid, "text")) {
        pending = true;
        item.force.push("vector");
      }
    }
    if (pending) out.push(item);
  }
  return out.sort((a, b) => (a.captured_at < b.captured_at ? 1 : a.captured_at > b.captured_at ? -1 : a.file < b.file ? -1 : 1));
}

export interface DrainOptions {
  mode?: PendingMode;
  limit?: number;
  version?: number;
  env?: Env;
  db?: Database;
  lock?: boolean;
  onFrame?: (r: EnrichReport) => void;
}

export interface DrainReport {
  processed: number;
  done: number;
  fixed: number;
  developing: number;
  failed: number;
  errors: Array<{ file: string; error: string }>;
  items: EnrichReport[];
  ms: number;
  net: NetCounter;
}

export async function drain(paths: Paths, opts: DrainOptions = {}): Promise<DrainReport> {
  const t0 = performance.now();
  const mode = opts.mode ?? "normal";
  const release = opts.lock === false ? null : acquireLock(paths);
  const ownDb = !opts.db;
  const db = opts.db ?? openDb(paths);
  const report: DrainReport = { processed: 0, done: 0, fixed: 0, developing: 0, failed: 0, errors: [], items: [], ms: 0, net: newCounter() };
  try {
    const pending = findPending(paths, mode, { version: opts.version, db });
    for (const p of pending.slice(0, opts.limit ?? pending.length)) {
      try {
        const r = await enrichFrame(paths, p.file, {
          db,
          env: opts.env,
          version: opts.version,
          force: p.force,
          retryErrors: mode === "missing",
          retrySkips: mode === "missing",
        });
        report.processed++;
        report.items.push(r);
        if (r.done) report.done++;
        if (r.state === "fixed") report.fixed++;
        else if (r.state === "failed") report.failed++;
        else report.developing++;
        report.net.total += r.net.total;
        for (const [k, n] of Object.entries(r.net.byStage)) report.net.byStage[k] = (report.net.byStage[k] ?? 0) + n;
        opts.onFrame?.(r);
      } catch (e) {
        report.errors.push({ file: p.file, error: (e as Error).message });
      }
    }
    if (report.processed > 0) {
      try {
        writeDerived(db, paths);
      } catch {
        /* INDEX.md and PATCH.md are rebuilt by the next reindex */
      }
    }
  } finally {
    if (ownDb) db.close();
    release?.();
  }
  report.ms = Math.round(performance.now() - t0);
  return report;
}
