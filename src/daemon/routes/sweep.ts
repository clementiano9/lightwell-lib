import { basename, join } from "node:path";
import { clipJson } from "../../core/clip.ts";
import { applyStripOps, ensureStrip, stripSlug } from "../../core/edit.ts";
import { readFrameFile, updateFrameFile } from "../../core/frame.ts";
import { isoLocal, localDate } from "../../core/ids.ts";
import { frameRel } from "../../core/library.ts";
import { letGo } from "../../core/letgo.ts";
import { loadCandidates, readSweepState, selectSweep, writeSweepState } from "../../core/resurface.ts";
import { fail, json, type Route } from "../http.ts";
import { fileForRef } from "./clips.ts";

const DECISIONS = ["keep", "let_go", "regroup"] as const;
type Decision = (typeof DECISIONS)[number];

export const routes: Route[] = [
  {
    // At most ten frames, only on the sweep weekday. Frames already answered today drop out.
    method: "GET",
    pattern: "/api/sweep",
    handler: ({ d }) => {
      d.syncIfStale();
      const now = d.now();
      const prev = readSweepState(d.paths);
      const { uids, state } = selectSweep(loadCandidates(d.db), now, d.config().sweep_weekday, prev);
      if (state && (!prev || prev.date !== state.date)) writeSweepState(d.paths, state);
      const today = localDate(now);
      const items: Array<Record<string, unknown>> = [];
      for (const uid of uids) {
        const row = d.db.query("SELECT path FROM frames WHERE uid = ?").get(uid) as { path: string } | null;
        if (!row) continue;
        const file = join(d.paths.library, row.path);
        try {
          const fm = readFrameFile(file).fm;
          if (typeof fm.sweep?.last === "string" && fm.sweep.last.slice(0, 10) === today) continue;
          items.push(clipJson(d.paths, file, fm));
        } catch {
          /* let go or removed meanwhile */
        }
      }
      return json({ items });
    },
  },
  {
    method: "POST",
    pattern: "/api/sweep/:uid",
    handler: async ({ d, params, body }) => {
      const b = await body<{ decision?: unknown; strip?: unknown }>();
      if (!(DECISIONS as readonly unknown[]).includes(b.decision)) return fail(400, "bad_request", `decision must be one of ${DECISIONS.join(", ")}`);
      const decision = b.decision as Decision;
      let slug: string | null = null;
      if (decision === "regroup") {
        if (typeof b.strip !== "string" || !b.strip.trim()) return fail(400, "bad_request", "regroup needs a group (strip)");
        slug = stripSlug(b.strip);
      }
      const file = fileForRef(d, params.uid!);
      const id = basename(file, ".md");
      if (slug) ensureStrip(d.paths, slug, String(b.strip).trim(), d.now());
      const res = updateFrameFile(file, (doc) => {
        doc.fm.sweep = { last: isoLocal(d.now()), decision };
        if (slug) applyStripOps(doc.fm, [{ op: "add", slug }]);
      });
      d.emit("sweep", { decision });
      if (decision === "let_go") {
        letGo(d.paths, id, d.now());
        d.indexRel(frameRel(id));
        d.onLibraryChanged();
        return json({ decision, let_go: true, uid: res.fm.uid, id });
      }
      d.indexRel(frameRel(id));
      d.onLibraryChanged();
      return json({ decision, ...clipJson(d.paths, file, res.fm) });
    },
  },
];
