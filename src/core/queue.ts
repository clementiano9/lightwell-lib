import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { CliError, EXIT } from "./errors.ts";
import { writeFileAtomic } from "./fsutil.ts";
import { ingest, type IngestInput, type IngestResult } from "./ingest.ts";
import { queueDir, type Paths } from "./paths.ts";
import type { CapturedVia } from "./schema.ts";

// Captures that could not be written. They wait in <state>/queue/ and the daemon retries them every 30 s.
// This is the capture retry queue, not the enrichment queue in src/enrich/queue.ts.

export interface QueuedJob {
  v: 1;
  id: string;
  queued_at: string;
  attempts: number;
  last_error: string | null;
  captured_at: string;
  input: {
    kind: "file" | "url" | "text";
    // Name of the payload file inside the queue folder (file captures only).
    payload?: string;
    name?: string;
    url?: string;
    text?: string;
    title?: string;
    note?: string;
    for?: string;
    via?: CapturedVia;
    source?: { app?: string; context?: string };
  };
}

export interface QueueEntry {
  id: string;
  file: string;
  job: QueuedJob;
  payloadPath: string | null;
  raw: boolean;
}

const DEAD = "dead";
const STORE_BYTES_LIMIT = 256 * 1024 * 1024;

const newId = (): string => `${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
const safeExt = (name: string): string => {
  const e = extname(name).slice(1).toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(e) ? `.${e}` : "";
};

// Only failures that retrying can fix go to the queue: unusable input (no such file, bad URL) never will.
export function isRetryable(e: unknown): boolean {
  if (e instanceof CliError) return e.code === EXIT.error;
  return true;
}

export function enqueue(paths: Paths, input: IngestInput, error: string, now = new Date()): QueuedJob {
  const dir = queueDir(paths);
  mkdirSync(dir, { recursive: true });
  const id = newId();
  const job: QueuedJob = {
    v: 1,
    id,
    queued_at: now.toISOString(),
    attempts: 1,
    last_error: error.slice(0, 300),
    captured_at: (input.capturedAt ?? now).toISOString(),
    input: {
      kind: input.kind,
      name: input.name,
      url: input.url,
      text: input.text,
      title: input.title,
      note: input.note,
      for: input.for,
      via: input.via,
      source: input.source,
    },
  };
  if (input.kind === "file") {
    const name = input.name ?? (input.path ? basename(input.path) : `pasted${input.ext ? "." + input.ext : ""}`);
    const payload = `${id}${safeExt(name) || (input.ext ? "." + input.ext : "")}`;
    if (input.bytes) writeFileSync(join(dir, payload), input.bytes);
    else if (input.path) {
      if (statSync(input.path).size > STORE_BYTES_LIMIT) throw new CliError(EXIT.error, `${input.path} is too large to queue`);
      copyFileSync(input.path, join(dir, payload));
    }
    job.input.payload = payload;
    job.input.name = name;
  }
  writeFileAtomic(join(dir, `${id}.json`), JSON.stringify(job, null, 1) + "\n");
  return job;
}

function readJob(file: string): QueuedJob | null {
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as QueuedJob;
    return j && j.v === 1 && j.input && typeof j.id === "string" ? j : null;
  } catch {
    return null;
  }
}

// JSON jobs, plus loose files another client (the hotkey agent) moved in after a failed `taste add`.
export function listQueue(paths: Paths): QueueEntry[] {
  const dir = queueDir(paths);
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return [];
  }
  const jobFiles = new Set(names.filter((n) => n.endsWith(".json")));
  const payloads = new Set<string>();
  const out: QueueEntry[] = [];
  for (const n of names) {
    if (!n.endsWith(".json") || n.startsWith(".")) continue;
    const job = readJob(join(dir, n));
    if (!job) continue;
    if (job.input.payload) payloads.add(job.input.payload);
    out.push({ id: job.id, file: join(dir, n), job, payloadPath: job.input.payload ? join(dir, job.input.payload) : null, raw: false });
  }
  for (const n of names) {
    if (n.startsWith(".") || jobFiles.has(n) || payloads.has(n) || n === DEAD) continue;
    const full = join(dir, n);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (!st.isFile() || Date.now() - st.mtimeMs < 1000) continue;
    const id = `raw-${n}`;
    const job: QueuedJob = {
      v: 1,
      id,
      queued_at: new Date(st.mtimeMs).toISOString(),
      attempts: 0,
      last_error: null,
      captured_at: new Date(st.mtimeMs).toISOString(),
      input: { kind: "file", payload: n, name: n, via: "hotkey" },
    };
    out.push({ id, file: full, job, payloadPath: full, raw: true });
  }
  return out;
}

export interface RetryReport {
  ingested: IngestResult[];
  failed: number;
  stuck: number;
}

function toInput(e: QueueEntry): IngestInput {
  const i = e.job.input;
  return {
    kind: i.kind,
    path: e.payloadPath ?? undefined,
    name: i.name,
    url: i.url,
    text: i.text,
    title: i.title,
    note: i.note,
    for: i.for,
    via: i.via,
    source: i.source,
    capturedAt: new Date(e.job.captured_at),
  };
}

function bury(paths: Paths, e: QueueEntry): void {
  const dead = join(queueDir(paths), DEAD);
  mkdirSync(dead, { recursive: true });
  for (const f of [e.raw ? null : e.file, e.payloadPath]) {
    if (f && existsSync(f)) renameSync(f, join(dead, basename(f)));
  }
}

// One pass over the queue. Successes are removed; failures stay with a bumped attempt count and are never dropped.
export function retryQueue(paths: Paths, ingestFn: (p: Paths, i: IngestInput) => IngestResult = ingest): RetryReport {
  const report: RetryReport = { ingested: [], failed: 0, stuck: 0 };
  for (const e of listQueue(paths)) {
    const input = toInput(e);
    if (e.payloadPath && !existsSync(e.payloadPath)) {
      bury(paths, e);
      report.stuck++;
      continue;
    }
    try {
      const r = ingestFn(paths, input);
      report.ingested.push(r);
      for (const f of [e.raw ? null : e.file, e.payloadPath]) if (f) rmSync(f, { force: true });
    } catch (err) {
      if (!isRetryable(err)) {
        bury(paths, e);
        report.stuck++;
        continue;
      }
      report.failed++;
      if (!e.raw) {
        e.job.attempts += 1;
        e.job.last_error = (err as Error).message.slice(0, 300);
        try {
          writeFileAtomic(e.file, JSON.stringify(e.job, null, 1) + "\n");
        } catch {
          /* the entry stays as it was */
        }
      }
    }
  }
  return report;
}
