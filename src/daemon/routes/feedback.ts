import { basename } from "node:path";
import { applyFeedback } from "../../core/edit.ts";
import { readFrameFile, updateFrameFile } from "../../core/frame.ts";
import { frameRel } from "../../core/library.ts";
import { readSheet, setSheetVerdict } from "../../core/sheets.ts";
import { fail, json, type Route } from "../http.ts";
import { fileForRef } from "./clips.ts";

type Verdict = "used" | "not_this";

export const routes: Route[] = [
  {
    method: "POST",
    pattern: "/api/feedback",
    handler: async ({ d, body }) => {
      const b = await body<{ uid?: unknown; verdict?: unknown; sheet_id?: unknown }>();
      if (typeof b.uid !== "string") return fail(400, "bad_request", "uid is required");
      if (b.verdict !== "used" && b.verdict !== "not_this") return fail(400, "bad_request", "verdict must be used or not_this");
      if (b.sheet_id !== undefined && typeof b.sheet_id !== "string") return fail(400, "bad_request", "sheet_id must be a string");
      const verdict: Verdict = b.verdict;
      const file = fileForRef(d, b.uid);
      const current = readFrameFile(file).fm;
      const uid = String(current.uid);
      const sheetId = typeof b.sheet_id === "string" ? b.sheet_id : null;

      // With a sheet, each frame carries one verdict: choosing the other one moves the count instead of adding to it.
      let prior: Verdict | null = null;
      if (sheetId) {
        const sheet = readSheet(d.paths, sheetId);
        if (!sheet) return fail(404, "not_found", "no such sheet");
        prior = sheet.meta.feedback?.[uid] ?? null;
        if (prior === verdict) return json({ uid, verdict, sheet_id: sheetId, feedback: current.feedback ?? { used: 0, not_this: 0, last: null } });
        setSheetVerdict(d.paths, sheetId, uid, verdict);
      }
      const res = updateFrameFile(file, (doc) => {
        if (prior) {
          const f = { used: 0, not_this: 0, last: null as string | null, ...(doc.fm.feedback ?? {}) };
          f[prior] = Math.max(0, f[prior] - 1);
          doc.fm.feedback = f;
        }
        applyFeedback(doc.fm, verdict, d.now());
      });
      d.indexRel(frameRel(basename(file, ".md")));
      d.emit("feedback", { verdict, via: sheetId ? "sheet" : "api" });
      return json({ uid, verdict, sheet_id: sheetId, feedback: res.fm.feedback });
    },
  },
];
