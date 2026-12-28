import { syncCache } from "../../cache/indexer.ts";
import { runDoctor } from "../../core/doctor.ts";
import { json, type Route } from "../http.ts";
import { rebuildDerived } from "../derived.ts";
import { runBackfill } from "../timers.ts";

export const routes: Route[] = [
  {
    method: "POST",
    pattern: "/api/reindex",
    handler: async ({ d, req }) => {
      let full = false;
      try {
        full = ((await req.json()) as { full?: boolean }).full === true;
      } catch {
        /* no body */
      }
      if (full) {
        for (const t of ["frames_fts", "frames", "vectors", "strips", "vocab"]) d.db.exec(`DELETE FROM ${t}`);
        d.db.exec("DELETE FROM meta WHERE key LIKE 'bad:%' OR key = 'strips_sig'");
      }
      const sync = syncCache(d.db, d.paths, { touch: true });
      rebuildDerived(d);
      d.wakeWorker();
      if (full) void runBackfill(d);
      return json({
        frames: sync.total,
        indexed: sync.indexed,
        removed: sync.removed,
        invalid: sync.invalid.length,
        invalid_files: sync.invalid.map((i) => ({ file: i.file, message: i.message })),
      });
    },
  },
  {
    method: "GET",
    pattern: "/api/doctor",
    handler: async ({ d }) => {
      d.syncIfStale(0);
      const r = await runDoctor(d.paths, { daemon: { running: true, pid: process.pid, port: d.port, version: d.version, uptime_ms: Date.now() - d.startedAt, queue: d.queueStatus() } });
      return json({ ...r.report, exit_code: r.code });
    },
  },
];
