import type { Database } from "bun:sqlite";
import { rmSync } from "node:fs";
import { basename, join } from "node:path";
import { openDb } from "../cache/db.ts";
import { indexOne } from "../cache/indexer.ts";
import { CliError, EXIT } from "../core/errors.ts";
import { cloudChoice, groupCloud, wantsCloud } from "../core/group-cloud.ts";
import { readFrameFile, splitBody } from "../core/frame.ts";
import { applyDaemonPatch } from "../core/merge.ts";
import type { Paths } from "../core/paths.ts";
import { ENRICH_VERSION, type FM } from "../core/schema.ts";
import { appendEvent } from "../events.ts";
import { NetDenied, newCounter, type NetCounter } from "../net/fetch.ts";
import { editBody } from "./body.ts";
import { CANONICAL_ORDER, Skip, slugReason, type Env, type Scratch, type StageContext, type StageDef, type StageName } from "./context.ts";
import { cloud } from "./stages/cloud.ts";
import { labels } from "./stages/labels.ts";
import { meta } from "./stages/meta.ts";
import { ocr } from "./stages/ocr.ts";
import { palette } from "./stages/palette.ts";
import { summary } from "./stages/summary.ts";
import { tags } from "./stages/tags.ts";
import { thumb } from "./stages/thumb.ts";
import { transcript } from "./stages/transcript.ts";
import { vector } from "./stages/vector.ts";
import { ToolMissing } from "./tools.ts";

// Execution order. The vector stage runs last because its text embedding includes the tags and the summary.
export const STAGES: readonly StageDef[] = [meta, thumb, palette, ocr, labels, transcript, tags, summary, vector, cloud];

// A skip that a later run, with the tool, network, cloud switch or key back, can turn into ok. cloud-off and
// cloud-no-key are here too: without them a frame opted into cloud before the owner flips the global switch on
// (or adds a key) would stay skipped forever, since its cloud status is already defined once it has skipped once.
export const RETRIABLE_SKIP = /^skip:(missing-|net-denied|speech-unavailable|vision-unavailable|cloud-off|cloud-no-key)/;

export interface EnrichOptions {
  version?: number;
  force?: readonly string[];
  retrySkips?: boolean;
  retryErrors?: boolean;
  db?: Database;
  env?: Env;
  backoffMs?: readonly number[];
  attempts?: number;
}

export interface EnrichReport {
  uid: string;
  id: string;
  type: string;
  ran: string[];
  stages: Record<string, string>;
  attempts: Record<string, number>;
  done: boolean;
  state: string;
  ms: number;
  net: NetCounter;
}

interface Verdict {
  done: boolean;
  state: "developing" | "fixed" | "failed";
}

// `fixed` needs every stage ok or skipped; a skip caused by a missing tool keeps the frame `developing` so a reindex retries it.
export function verdictOf(stages: Record<string, string>, plan: readonly string[]): Verdict {
  const vals = plan.map((n) => stages[n]);
  if (vals.some((v) => v === undefined)) return { done: false, state: "developing" };
  const done = vals as string[];
  if (done.some((v) => v.startsWith("error:"))) {
    const tried = done.filter((v) => !v.startsWith("skip:"));
    return { done: false, state: tried.length > 0 && tried.every((v) => v.startsWith("error:")) ? "failed" : "developing" };
  }
  return { done: true, state: done.some((v) => v.startsWith("skip:missing-")) ? "developing" : "fixed" };
}

const orderStages = (m: Record<string, string>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const k of CANONICAL_ORDER) if (m[k] !== undefined) out[k] = m[k]!;
  for (const k of Object.keys(m)) if (!(k in out)) out[k] = m[k]!;
  return out;
};

// Test fault injectors: TASTE_TEST_FAIL_STAGE=ocr (always), ocr:2 (first two attempts), a,b or * for several or all.
function injectedFailures(env: Env, stage: string): number {
  const spec = env.TASTE_TEST_FAIL_STAGE;
  if (!spec) return 0;
  for (const part of spec.split(",")) {
    const [name, n] = part.trim().split(":");
    if (name === "*" || name === "all" || name === stage) return n ? Number(n) : Infinity;
  }
  return 0;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error("timeout")), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

function backoffSchedule(env: Env, given?: readonly number[]): readonly number[] {
  const fast = Number(env.TASTE_TEST_BACKOFF_MS);
  if (Number.isFinite(fast) && fast >= 0 && env.TASTE_TEST_BACKOFF_MS) return [fast, fast];
  return given ?? [250, 1000];
}

function planRun(plan: readonly StageDef[], dirty: ReadonlySet<StageName>): Set<StageName> {
  const run = new Set<StageName>(dirty);
  for (let changed = true; changed; ) {
    changed = false;
    for (const s of plan) {
      const want = !run.has(s.name) && s.uses.some((u) => run.has(u));
      if (want) {
        run.add(s.name);
        changed = true;
      }
      if (run.has(s.name)) {
        for (const p of s.scratchFrom ?? []) {
          if (plan.some((x) => x.name === p) && !run.has(p)) {
            run.add(p);
            changed = true;
          }
        }
      }
    }
  }
  return run;
}

async function attemptStage(
  stage: StageDef,
  ctx: StageContext,
  env: Env,
  maxAttempts: number,
  backoff: readonly number[],
): Promise<{ status: string; attempts: number; out?: Awaited<ReturnType<StageDef["run"]>> }> {
  let last = "failed";
  const injected = injectedFailures(env, stage.name);
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (attempt <= injected) throw new Error("injected-failure");
      const out = await withTimeout(stage.run(ctx), stage.timeoutMs + 5000);
      return { status: out.status ?? "ok", attempts: attempt, out };
    } catch (e) {
      if (e instanceof Skip) return { status: `skip:${e.reason}`, attempts: attempt };
      if (e instanceof ToolMissing) return { status: `skip:missing-${e.tool}`, attempts: attempt };
      if (e instanceof NetDenied) return { status: "skip:net-denied", attempts: attempt };
      last = (e as Error).message ?? "failed";
      if (attempt < maxAttempts) await sleep(backoff[Math.min(attempt - 1, backoff.length - 1)] ?? 250);
    }
  }
  return { status: `error:${slugReason(last)}`, attempts: maxAttempts };
}

// Writes one stage's result through the daemon merge, so owner edits made meanwhile survive.
async function persist(file: string, patch: FM, bodyFn?: (body: string) => string): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      applyDaemonPatch(file, patch, bodyFn);
      return;
    } catch (e) {
      if (!(e instanceof CliError) || e.code !== EXIT.conflict || i >= 4) throw e;
      await sleep(40 * (i + 1));
    }
  }
}

export async function enrichFrame(paths: Paths, file: string, opts: EnrichOptions = {}): Promise<EnrichReport> {
  const t0 = performance.now();
  const env = opts.env ?? process.env;
  const version = opts.version ?? ENRICH_VERSION;
  const net = newCounter();
  const first = readFrameFile(file);
  const uid = String(first.fm.uid);
  const id = basename(file).replace(/\.md$/, "");
  const wantCloud = wantsCloud(cloudChoice(groupCloud(paths), first.fm));
  const plan = STAGES.filter((s) => s.name !== "cloud" || wantCloud);
  const planNames = plan.map((s) => s.name);

  const prior = first.fm.enrich ?? { version: 0, done: false, stages: {} };
  const stages: Record<string, string> = prior.version === version ? { ...(prior.stages ?? {}) } : {};
  const force = new Set(opts.force ?? []);
  const dirty = new Set<StageName>();
  for (const s of plan) {
    const st = stages[s.name];
    if (force.has(s.name) || st === undefined) dirty.add(s.name);
    else if (st.startsWith("error:") && opts.retryErrors) dirty.add(s.name);
    else if (RETRIABLE_SKIP.test(st) && opts.retrySkips) dirty.add(s.name);
    // A skipped cloud stage that is wanted again (a group or the owner said so) is tried again.
    else if (s.name === "cloud" && st.startsWith("skip:")) dirty.add(s.name);
  }
  const toRun = planRun(plan, dirty);

  const ownDb = !opts.db;
  const db = opts.db ?? openDb(paths);
  const report: EnrichReport = { uid, id, type: String(first.fm.type), ran: [], stages: {}, attempts: {}, done: false, state: String(first.fm.state), ms: 0, net };
  const scratch: Scratch = {};
  const maxAttempts = opts.attempts ?? 3;
  const backoff = backoffSchedule(env, opts.backoffMs);
  const rel = `frames/${id}.md`;

  try {
    for (const stage of plan) {
      if (!toRun.has(stage.name)) continue;
      if (env.TASTE_TEST_CRASH_AT === stage.name) process.kill(process.pid, "SIGKILL");
      const doc = readFrameFile(file);
      const ctx: StageContext = {
        paths,
        env,
        file,
        rel,
        id,
        uid,
        fm: doc.fm,
        parts: splitBody(doc.body),
        assetDir: join(paths.library, "assets", id),
        tmpDir: join(paths.cache, "tmp", uid),
        scratch,
        net,
        db,
      };
      const res = await attemptStage(stage, ctx, env, maxAttempts, backoff);
      stages[stage.name] = res.status;
      report.ran.push(stage.name);
      report.attempts[stage.name] = res.attempts;

      const verdict = verdictOf(stages, planNames);
      const patch: FM = { ...(res.out?.patch ?? {}) };
      patch.state = verdict.state;
      patch.enrich = { version, done: verdict.done, stages: orderStages(stages) };
      const edit = res.out?.body;
      const title = doc.fm.title_by === "owner" ? doc.fm.title : String(patch.title ?? doc.fm.title);
      await persist(file, patch, edit ? (body) => editBody(body, title, edit) : undefined);
    }
    // Nothing ran: still make sure the frame says what its stages say.
    const verdict = verdictOf(stages, planNames);
    if (report.ran.length === 0) {
      const cur = readFrameFile(file).fm;
      if (cur.state !== verdict.state || cur.enrich?.done !== verdict.done || cur.enrich?.version !== version) {
        await persist(file, { state: verdict.state, enrich: { version, done: verdict.done, stages: orderStages(stages) } });
      }
    }
    report.stages = orderStages(stages);
    report.done = verdict.done;
    report.state = verdict.state;
    if (verdict.done && verdict.state === "fixed") rmSync(join(paths.cache, "tmp", uid), { recursive: true, force: true });
    indexOne(db, paths, rel);
  } finally {
    if (ownDb) db.close();
  }
  report.ms = Math.round(performance.now() - t0);
  if (report.ran.length > 0) {
    appendEvent(paths, "enrich", { uid, type: report.type, ms: report.ms, done: report.done, state: report.state, ran: report.ran });
    for (const [stage, count] of Object.entries(net.byStage)) if (count > 0) appendEvent(paths, "net", { stage, count, uid });
  }
  return report;
}
