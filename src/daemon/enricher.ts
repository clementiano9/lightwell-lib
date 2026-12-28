import { join } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";
import type { Enricher } from "../core/enrich-iface.ts";
import type { Paths } from "../core/paths.ts";
import { backfillVectors } from "../enrich/backfill.ts";
import { fullMedia } from "../enrich/fullmedia.ts";
import { enrichFrame } from "../enrich/pipeline.ts";
import { acquireLock, findPending } from "../enrich/queue.ts";

const LOCK_WAIT_MS = 60_000;

// Takes the enrichment lock so a `taste enrich --drain` in a terminal and the daemon never develop frames at the same time.
async function withEnrichLock<T>(paths: Paths, fn: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      const release = acquireLock(paths);
      try {
        return await fn();
      } finally {
        release();
      }
    } catch (e) {
      if (!(e instanceof CliError) || e.code !== EXIT.conflict || Date.now() > deadline) throw e;
      await Bun.sleep(1000);
    }
  }
}

// The one place the enrichment pipeline is attached to the daemon.
export function defaultEnricher(): Enricher | null {
  if (process.env.TASTE_NO_ENRICH === "1") return null;
  return {
    name: "pipeline",
    fullMedia: (paths, rel) => fullMedia(paths, rel),
    backfill: (paths, db, opts) => backfillVectors(paths, db, { ...opts, lock: (fn) => withEnrichLock(paths, fn) }),
    enrich: (paths, rel, { db }) =>
      withEnrichLock(paths, async () => {
        await enrichFrame(paths, join(paths.library, rel), { db });
      }),
    pending: (paths, db) => findPending(paths, "normal", { db }).map((p) => p.rel),
    stuck: (paths, db) => findPending(paths, "missing", { db }).map((p) => p.rel),
    retry: (paths, rel, { db }) =>
      withEnrichLock(paths, async () => {
        const r = await enrichFrame(paths, join(paths.library, rel), { db, retryErrors: true, retrySkips: true });
        return { done: r.done, state: r.state, failed: Object.values(r.stages).some((v) => v.startsWith("error:")) };
      }),
  };
}
