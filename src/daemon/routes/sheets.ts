import { listSheets, readSheet, type SheetMeta } from "../../core/sheets.ts";
import { fail, intParam, json, type Route } from "../http.ts";

interface ParsedLine {
  rank: number;
  title: string;
  type: string;
  mood: string[];
  palette: string[];
  why: string;
  path: string;
  image: string | null;
}

// The saved text is exactly what the harness saw, so the Sheets view reads its frame lines back from it.
export function parseFrameLines(text: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const line of text.split("\n")) {
    const m = /^(\d)\. (.*)$/.exec(line);
    if (!m) continue;
    const f = m[2]!.split(" | ");
    if (f.length < 7) continue;
    out.push({
      rank: Number(m[1]),
      title: f[0]!,
      type: f[1]!,
      mood: f[2]!.split(",").map((s) => s.trim()).filter(Boolean),
      palette: f[3]!.split(" ").filter(Boolean),
      why: f[4]!,
      path: f[5]!,
      image: f[6] === "no image" ? null : f[6]!,
    });
  }
  return out;
}

const summary = (m: SheetMeta) => ({
  id: m.sheet,
  created_at: m.created_at,
  harness: m.harness,
  event: m.event,
  session: m.session ?? null,
  task_head: m.task_head ?? null,
  frames: m.frames,
  chars: m.chars,
});

export const routes: Route[] = [
  {
    method: "GET",
    pattern: "/api/sheets",
    handler: ({ d, query }) => {
      const { items, next } = listSheets(d.db, d.paths, { limit: intParam(query.get("limit"), "limit", 30, 1, 100), before: query.get("before") ?? undefined });
      const out = items.map((row) => {
        const doc = readSheet(d.paths, row.id);
        return doc ? summary(doc.meta) : { id: row.id, created_at: row.created_at, harness: row.harness, event: row.event, session: row.session, task_head: null, frames: row.frames, chars: row.chars };
      });
      return json({ items: out, next });
    },
  },
  {
    method: "GET",
    pattern: "/api/sheets/:id",
    handler: ({ d, params }) => {
      const doc = readSheet(d.paths, params.id!);
      if (!doc) return fail(404, "not_found", "no such sheet");
      const lines = parseFrameLines(doc.text);
      const present = new Set((d.db.query("SELECT uid FROM frames").all() as Array<{ uid: string }>).map((r) => r.uid));
      const frames = lines.map((l, i) => {
        const uid = doc.meta.frames[i] ?? null;
        return { ...l, uid, score: doc.meta.scores[i] ?? null, verdict: uid ? (doc.meta.feedback?.[uid] ?? null) : null, available: uid !== null && present.has(uid) };
      });
      const text = doc.text.split("\n");
      return json({
        ...summary(doc.meta),
        stamp: text[0] ?? "",
        patch: text.find((l) => l.startsWith("Patch: ")) ?? null,
        text: doc.text,
        path: doc.path,
        frames,
      });
    },
  },
];
