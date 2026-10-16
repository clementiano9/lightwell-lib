import { readdirSync, rmSync, statSync, watch, type FSWatcher } from "node:fs";
import { join } from "node:path";
import { ingest } from "../core/ingest.ts";
import { frameRel } from "../core/library.ts";
import { framesDir, inboxDir, stripsDir } from "../core/paths.ts";
import { enqueue, isRetryable } from "../core/queue.ts";
import type { Daemon } from "./context.ts";

const PARTIAL = /\.(crdownload|part|tmp|download|partial)$/i;
const FRAME_DEBOUNCE_MS = 120;
const INBOX_POLL_MS = 400;
const MAX_INBOX_TRIES = 3;

export interface Watchers {
  stop(): void;
  scanInbox(): number;
}

interface Seen {
  size: number;
  mtimeMs: number;
  tries: number;
}

function listFilesUnder(dir: string, depth = 0): string[] {
  const out: string[] = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const full = join(dir, e.name);
    if (e.isFile()) out.push(full);
    else if (e.isDirectory() && depth < 4) out.push(...listFilesUnder(full, depth + 1));
  }
  return out;
}

// Keeps the cache current when frames or strips change on disk, and turns files dropped in inbox/ into frames.
export function startWatchers(d: Daemon, opts: { reconcileMs?: number } = {}): Watchers {
  const watchers: FSWatcher[] = [];
  const pending = new Set<string>();
  let frameTimer: ReturnType<typeof setTimeout> | null = null;
  let stripTimer: ReturnType<typeof setTimeout> | null = null;
  let inboxTimer: ReturnType<typeof setTimeout> | null = null;
  const seen = new Map<string, Seen>();

  function flushFrames(): void {
    frameTimer = null;
    const names = [...pending];
    pending.clear();
    try {
      if (names.includes("*")) d.syncIfStale(0);
      else for (const n of names) d.indexRel(frameRel(n.replace(/\.md$/, "")));
      d.onLibraryChanged();
    } catch (e) {
      d.log(`watcher could not index: ${(e as Error).message}`);
    }
  }

  function onFrameEvent(_event: string, filename: string | null): void {
    const name = filename ?? "*";
    if (name !== "*" && (name.startsWith(".") || !name.endsWith(".md"))) return;
    pending.add(name);
    frameTimer ??= setTimeout(flushFrames, FRAME_DEBOUNCE_MS);
  }

  function onStripEvent(_event: string, filename: string | null): void {
    if (filename && (filename.startsWith(".") || !filename.endsWith(".md"))) return;
    stripTimer ??= setTimeout(() => {
      stripTimer = null;
      d.syncIfStale(0);
      d.onLibraryChanged();
    }, FRAME_DEBOUNCE_MS);
  }

  const queueInboxScan = (ms = 300) => {
    inboxTimer ??= setTimeout(() => {
      inboxTimer = null;
      if (scanInbox() > 0) queueInboxScan(INBOX_POLL_MS);
    }, ms);
  };

  // A file is taken once its size and mtime were the same on two scans in a row. Returns files still waiting.
  function scanInbox(): number {
    const dir = inboxDir(d.paths);
    let waiting = 0;
    let took = false;
    let top;
    try {
      top = readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith("."));
    } catch {
      return 0;
    }
    for (const entry of top) {
      const root = join(dir, entry.name);
      const files = entry.isDirectory() ? listFilesUnder(root) : entry.isFile() ? [root] : [];
      let ready = true;
      for (const f of files) {
        if (PARTIAL.test(f)) {
          ready = false;
          waiting++;
          continue;
        }
        let st;
        try {
          st = statSync(f);
        } catch {
          continue;
        }
        const prev = seen.get(f);
        if (!prev || prev.size !== st.size || prev.mtimeMs !== st.mtimeMs) {
          seen.set(f, { size: st.size, mtimeMs: st.mtimeMs, tries: prev?.tries ?? 0 });
          ready = false;
          waiting++;
        }
      }
      if (!ready) continue;
      let allTaken = true;
      for (const f of files) {
        const state = seen.get(f);
        try {
          const r = ingest(d.paths, { kind: "file", path: f, via: "drop" });
          if (!r.duplicate) d.indexRel(frameRel(r.id));
          d.emit("capture", { via: "drop", duplicate: r.duplicate });
          rmSync(f, { force: true });
          seen.delete(f);
          took = true;
        } catch (e) {
          if (state) state.tries++;
          d.log(`inbox: could not keep ${f}: ${(e as Error).message}`);
          if (state && state.tries >= MAX_INBOX_TRIES && isRetryable(e)) {
            try {
              enqueue(d.paths, { kind: "file", path: f, via: "drop" }, (e as Error).message);
              rmSync(f, { force: true });
              seen.delete(f);
              continue;
            } catch {
              /* stays in the inbox */
            }
          }
          allTaken = false;
          waiting++;
        }
      }
      if (allTaken && entry.isDirectory()) rmSync(root, { recursive: true, force: true });
    }
    if (took) d.onLibraryChanged();
    return waiting;
  }

  const tryWatch = (dir: string, cb: (e: string, f: string | null) => void) => {
    try {
      watchers.push(watch(dir, { persistent: false }, (e, f) => cb(e, f === null ? null : String(f))));
    } catch (e) {
      d.log(`cannot watch ${dir}: ${(e as Error).message}`);
    }
  };
  tryWatch(framesDir(d.paths), onFrameEvent);
  tryWatch(stripsDir(d.paths), onStripEvent);
  tryWatch(inboxDir(d.paths), () => queueInboxScan());
  queueInboxScan(50);

  // fs events can be dropped under load; this catches whatever they missed.
  const reconcile = setInterval(() => {
    try {
      d.syncIfStale(opts.reconcileMs ?? 3000);
      queueInboxScan(0);
    } catch (e) {
      d.log(`reconcile failed: ${(e as Error).message}`);
    }
  }, opts.reconcileMs ?? 3000);

  return {
    scanInbox,
    stop() {
      for (const w of watchers) w.close();
      clearInterval(reconcile);
      for (const t of [frameTimer, stripTimer, inboxTimer]) if (t) clearTimeout(t);
    },
  };
}
