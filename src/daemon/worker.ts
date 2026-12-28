import { join } from "node:path";
import { readFrameFile } from "../core/frame.ts";
import { applyDaemonPatch, waitForQuiet } from "../core/merge.ts";
import type { Daemon } from "./context.ts";
import { cutFirstGroups } from "./timers.ts";

// A failed pass is retried three times; TASTE_TEST_WORKER_BACKOFF_MS shortens the waits for tests.
const backoffSchedule = (): number[] => {
  const t = Number(process.env.TASTE_TEST_WORKER_BACKOFF_MS);
  return process.env.TASTE_TEST_WORKER_BACKOFF_MS && Number.isFinite(t) ? [t, t, t] : [5_000, 30_000, 300_000];
};
const RESCAN_MS = 10 * 60 * 1000;

interface Attempt {
  tries: number;
  retryAt: number;
  final: boolean;
}

export interface Worker {
  wake(): void;
  queue(rels: readonly string[]): void;
  pending(): number;
  idle(): Promise<void>;
  stop(): void;
}

const allErrors = (stages: Record<string, unknown> | undefined): boolean => {
  const vals = Object.values(stages ?? {});
  return vals.length > 0 && vals.every((v) => typeof v === "string" && v.startsWith("error:"));
};

// Develops one frame at a time, newest first. The enrichment pipeline writes the frame itself; this loop only
// decides which frame is next, waits out an edit in progress, retries a crash, and makes sure a frame whose
// every stage failed ends up `failed` rather than stuck.
export function createWorker(d: Daemon): Worker {
  const BACKOFF_MS = backoffSchedule();
  const attempts = new Map<string, Attempt>();
  const extra = new Set<string>();
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastScan = 0;

  // Fresh frames come straight from the cache; the pipeline's own scan (older enrichment version, unfinished
  // stages) runs at start-up and every ten minutes because it reads every frame file.
  const candidates = (): string[] => {
    const fresh = d.db
      .query("SELECT path FROM frames WHERE enrich_done = 0 AND state IN ('latent', 'developing') ORDER BY captured_at DESC LIMIT 200")
      .all() as Array<{ path: string }>;
    return [...fresh.map((r) => r.path), ...extra];
  };

  const due = (rel: string, now: number): boolean => {
    const a = attempts.get(rel);
    return !a || (!a.final && a.retryAt <= now);
  };

  async function develop(rel: string): Promise<void> {
    const file = join(d.paths.library, rel);
    const started = Date.now();
    const tries = (attempts.get(rel)?.tries ?? 0) + 1;
    let thrown: string | null = null;
    let uid = "";
    try {
      await waitForQuiet(file);
      uid = String(readFrameFile(file).fm.uid);
      await d.enricher!.enrich(d.paths, rel, { db: d.db });
    } catch (e) {
      thrown = (e as Error).message ?? String(e);
      d.log(`enrich ${rel} failed (attempt ${tries}): ${thrown}`);
    }
    const retry = thrown !== null && tries <= BACKOFF_MS.length;
    attempts.set(rel, { tries, retryAt: Date.now() + (BACKOFF_MS[tries - 1] ?? 0), final: !retry });
    extra.delete(rel);
    if (retry) schedule(BACKOFF_MS[tries - 1]! + 50);
    try {
      const { fm } = readFrameFile(file);
      const stages = { ...(fm.enrich?.stages ?? {}) } as Record<string, string>;
      if (thrown !== null && !retry) stages.pipeline = `error:${thrown.replace(/\s+/g, " ").slice(0, 120)}`;
      if (allErrors(stages) && fm.state !== "failed") {
        applyDaemonPatch(file, { state: "failed", enrich: { ...(fm.enrich ?? { version: 1, done: false }), stages } });
      } else if (thrown !== null && !retry) {
        applyDaemonPatch(file, { enrich: { ...(fm.enrich ?? { version: 1, done: false }), stages } });
      }
    } catch (e) {
      d.log(`settling ${rel} failed: ${(e as Error).message}`);
    }
    d.indexRel(rel);
    d.emit("worker", { uid, ms: Date.now() - started, ok: thrown === null });
    d.onLibraryChanged();
  }

  async function pass(): Promise<void> {
    if (!d.enricher) return;
    if (Date.now() - lastScan > RESCAN_MS) {
      lastScan = Date.now();
      try {
        for (const rel of d.enricher.pending?.(d.paths, d.db) ?? []) extra.add(rel);
      } catch (e) {
        d.log(`pending scan failed: ${(e as Error).message}`);
      }
    }
    do {
      again = false;
      for (;;) {
        if (stopped) return;
        const now = Date.now();
        const next = candidates().find((rel) => due(rel, now));
        if (!next) break;
        await develop(next);
      }
    } while (again && !stopped);
  }

  function wake(): void {
    if (stopped || !d.enricher) return;
    if (running) {
      again = true;
      return;
    }
    running = pass()
      .then(() => {
        if (!stopped && d.enricher) cutFirstGroups(d);
      })
      .catch((e) => d.log(`worker pass failed: ${(e as Error).message}`))
      .finally(() => {
        running = null;
      });
  }

  function schedule(ms: number): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(wake, ms);
  }

  const rescan = setInterval(() => {
    lastScan = 0;
    wake();
  }, RESCAN_MS);
  rescan.unref();

  return {
    wake,
    queue(rels) {
      if (!rels.length || !d.enricher) return;
      for (const rel of rels) {
        attempts.delete(rel);
        extra.add(rel);
      }
      wake();
    },
    pending: () => {
      const now = Date.now();
      return candidates().filter((rel) => due(rel, now)).length;
    },
    idle: async () => {
      while (running) await running;
    },
    stop: () => {
      stopped = true;
      clearInterval(rescan);
      if (timer) clearTimeout(timer);
    },
  };
}
