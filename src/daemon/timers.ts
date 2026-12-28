import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getMeta, setMeta } from "../cache/db.ts";
import { readFrameFile } from "../core/frame.ts";
import { writeFileAtomic } from "../core/fsutil.ts";
import { localDate } from "../core/ids.ts";
import { frameRel, listStripFiles } from "../core/library.ts";
import { purgeLetGo } from "../core/letgo.ts";
import { applyDaemonPatch } from "../core/merge.ts";
import { retryQueue } from "../core/queue.ts";
import { cutStrips, type CutReport } from "../core/strips.ts";
import type { Daemon } from "./context.ts";
import { rebuildDerived } from "./derived.ts";

const NIGHTLY_HOUR = 3;
export const NIGHTLY_GIVE_UP = 3;
const retriesFile = (d: Daemon): string => join(d.paths.state, "nightly-retries.json");
const nightlyRunning = new WeakSet<Daemon>();

export const retryIntervalMs = (override?: number): number => {
  if (override !== undefined) return override;
  const n = Number(process.env.TASTE_QUEUE_RETRY_MS);
  return Number.isFinite(n) && n >= 50 ? n : 30_000;
};

// One pass over the capture retry queue: what now succeeds becomes a frame and the worker is woken.
export function retryCaptures(d: Daemon): number {
  const r = retryQueue(d.paths);
  for (const item of r.ingested) {
    if (!item.duplicate) d.indexRel(frameRel(item.id));
    d.emit("capture", { via: "retry", duplicate: item.duplicate });
  }
  if (r.ingested.length) d.onLibraryChanged();
  if (r.failed || r.stuck) d.log(`capture queue: ${r.ingested.length} kept, ${r.failed} still failing, ${r.stuck} given up`);
  return r.ingested.length;
}

interface RetryState {
  // Failed nights so far, by frame uid.
  counts: Record<string, number>;
  // Frames kept as fixed after the last failed night; they are not retried again unless something sets them developing.
  gave_up: string[];
}

function readRetries(d: Daemon): RetryState {
  try {
    const v = JSON.parse(readFileSync(retriesFile(d), "utf8")) as Partial<RetryState>;
    return {
      counts: v.counts && typeof v.counts === "object" && !Array.isArray(v.counts) ? v.counts : {},
      gave_up: Array.isArray(v.gave_up) ? v.gave_up.filter((u): u is string => typeof u === "string") : [],
    };
  } catch {
    return { counts: {}, gave_up: [] };
  }
}

// A frame that stays "developing" because a stage fails is tried again every night. After three failed nights it is kept as
// fixed with what it has, so the Table stops showing it as unfinished; `taste reindex --enrich-missing` still retries it.
export async function retryStuckFrames(d: Daemon): Promise<{ tried: number; recovered: number; gaveUp: number }> {
  const out = { tried: 0, recovered: 0, gaveUp: 0 };
  const e = d.enricher;
  if (!e?.stuck || !e.retry) return out;
  const prior = readRetries(d);
  const next: RetryState = { counts: {}, gave_up: [] };
  for (const rel of e.stuck(d.paths, d.db)) {
    let uid = "";
    try {
      const file = join(d.paths.library, rel);
      const before = readFrameFile(file).fm;
      uid = String(before.uid);
      if (prior.gave_up.includes(uid) && before.state === "fixed") {
        next.gave_up.push(uid);
        continue;
      }
      const r = await e.retry(d.paths, rel, { db: d.db });
      out.tried++;
      if (r.done) {
        out.recovered++;
      } else if (r.failed && r.state === "developing") {
        const failures = (prior.counts[uid] ?? 0) + 1;
        if (failures >= NIGHTLY_GIVE_UP) {
          const { fm } = readFrameFile(file);
          applyDaemonPatch(file, { state: "fixed", enrich: { ...(fm.enrich ?? { version: 1, stages: {} }), done: true } });
          next.gave_up.push(uid);
          out.gaveUp++;
          d.emit("enrich_gave_up", { uid, nights: failures });
        } else {
          next.counts[uid] = failures;
        }
      }
      d.indexRel(rel);
    } catch (err) {
      d.log(`nightly retry of ${rel} failed: ${(err as Error).message}`);
      if (uid && prior.counts[uid] !== undefined) next.counts[uid] = prior.counts[uid]!;
    }
  }
  try {
    mkdirSync(d.paths.state, { recursive: true });
    writeFileAtomic(retriesFile(d), JSON.stringify(next) + "\n");
  } catch {
    /* the counts restart from zero tomorrow */
  }
  if (out.tried) d.onLibraryChanged();
  return out;
}

const backfills = new WeakMap<Daemon, Promise<void>>();
const stoppedDaemons = new WeakSet<Daemon>();

// One backfill at a time; it picks up where an earlier one stopped because it only looks for what is missing.
export function runBackfill(d: Daemon): Promise<void> {
  const running = backfills.get(d);
  if (running) return running;
  const e = d.enricher;
  if (!e?.backfill || stoppedDaemons.has(d)) return Promise.resolve();
  const p = e
    .backfill(d.paths, d.db, { stopped: () => stoppedDaemons.has(d) })
    .then((n) => void (n && d.log(`vectors: ${n} restored`)))
    .catch((err) => d.log(`vector backfill failed: ${(err as Error).message}`))
    .finally(() => void backfills.delete(d));
  backfills.set(d, p);
  return p;
}

export async function backfillIdle(d: Daemon): Promise<void> {
  stoppedDaemons.add(d);
  await backfills.get(d);
}

const firstCutAt = new WeakMap<Daemon, number>();

// A library seeded between midnight and 03:00 would open on a near-empty Table until the nightly job ran. When enrichment has
// caught up and there are frames but no group at all, the first groups are cut now, at any hour.
export function cutFirstGroups(d: Daemon): CutReport | null {
  if (nightlyRunning.has(d) || d.queueStatus().enrich > 0) return null;
  const frames = (d.db.query("SELECT count(*) AS n FROM frames").get() as { n: number }).n;
  if (frames === 0 || firstCutAt.get(d) === frames) return null;
  firstCutAt.set(d, frames);
  if (listStripFiles(d.paths).length > 0) return null;
  try {
    const cut = cutStrips(d.db, d.paths, d.now());
    d.syncIfStale(0);
    rebuildDerived(d);
    d.log(`first groups: ${cut.created.length} cut after the first enrichment drain`);
    return cut;
  } catch (err) {
    d.log(`first group cut failed: ${(err as Error).message}`);
    return null;
  }
}

export interface NightlyReport {
  ran: boolean;
  created: number;
  retired: number;
  purged: number;
  retried: number;
  gaveUp: number;
}

// Once a day after 03:00: try stuck frames again, cut auto groups, purge old let-go frames, refresh the derived files.
export async function runNightly(d: Daemon, force = false): Promise<NightlyReport> {
  const now = d.now();
  const today = localDate(now);
  const idle: NightlyReport = { ran: false, created: 0, retired: 0, purged: 0, retried: 0, gaveUp: 0 };
  if (!force && (getMeta(d.db, "nightly_last") === today || now.getHours() < NIGHTLY_HOUR)) return idle;
  // The retry can take a while; the ten minute timer must not start a second pass beside it.
  if (nightlyRunning.has(d)) return idle;
  nightlyRunning.add(d);
  try {
    let retried = 0;
    let gaveUp = 0;
    try {
      const r = await retryStuckFrames(d);
      retried = r.tried;
      gaveUp = r.gaveUp;
    } catch (err) {
      d.log(`nightly retry failed: ${(err as Error).message}`);
    }
    d.syncIfStale(0);
    await runBackfill(d);
    const purged = purgeLetGo(d.paths, now);
    const cut = cutStrips(d.db, d.paths, now);
    d.syncIfStale(0);
    rebuildDerived(d);
    setMeta(d.db, "nightly_last", today);
    d.log(`nightly: ${retried} stuck frames retried, ${gaveUp} given up, ${cut.created.length} groups cut, ${cut.retired.length} retired, ${purged} let-go frames purged`);
    return { ran: true, created: cut.created.length, retired: cut.retired.length, purged, retried, gaveUp };
  } finally {
    nightlyRunning.delete(d);
  }
}

export function startTimers(d: Daemon, opts: { retryMs?: number } = {}): Array<ReturnType<typeof setInterval>> {
  const timers: Array<ReturnType<typeof setInterval>> = [];
  const guard = (name: string, fn: () => void | Promise<unknown>) => () => {
    const fail = (e: unknown) => d.log(`${name} failed: ${(e as Error).message}`);
    try {
      void Promise.resolve(fn()).catch(fail);
    } catch (e) {
      fail(e);
    }
  };
  const retry = guard("capture retry", () => void retryCaptures(d));
  timers.push(setInterval(retry, retryIntervalMs(opts.retryMs)));
  setTimeout(retry, 1000).unref();
  const nightly = guard("nightly job", async () => {
    if (!(await runNightly(d)).ran) cutFirstGroups(d);
  });
  timers.push(setInterval(nightly, 10 * 60 * 1000));
  setTimeout(nightly, 5000).unref();
  // A rebuilt cache has no vectors, so every start looks for missing ones.
  setTimeout(() => void runBackfill(d), 8000).unref();
  return timers;
}
