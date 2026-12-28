import type { Database } from "bun:sqlite";
import { basename, join } from "node:path";
import { emit } from "../core/emit.ts";
import { isoLocal } from "../core/ids.ts";
import { avoidedSql, computePatch, readLibraryPatch } from "../core/patch.ts";
import type { Paths } from "../core/paths.ts";
import { SheetExistsError, newSheetId, saveSheet, type Harness } from "../core/sheets.ts";
import { frameLine, imageFor, patchLine, type SheetFrame } from "../digest/sheet.ts";
import { buildWhy } from "../search/why.ts";

export const CARD_CAP = 1500;
export const CARD_FRAMES = 5;

interface Row {
  uid: string;
  id: string;
  title: string;
  type: string;
  mood: string | null;
  palette: string | null;
  path: string;
  used: number;
  for_project: string | null;
  strip_title: string | null;
}

const list = (v: string | null): string[] => {
  try {
    const x: unknown = JSON.parse(v ?? "[]");
    return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
};

// Frames kept for this project: saved "for" it, or in a group named after its folder.
function projectRows(db: Database, project: string, n: number): Row[] {
  return db
    .query(
      `SELECT f.uid, f.id, f.title, f.type, f.mood, f.palette, f.path, f.used, f.for_project,
              (SELECT s.title FROM json_each(f.strips) j JOIN strips s ON s.slug = j.value WHERE s.pinned = 1 ORDER BY s.ord LIMIT 1) AS strip_title
         FROM frames f
        WHERE (lower(f.for_project) = ?1
           OR EXISTS (SELECT 1 FROM json_each(f.strips) j WHERE lower(j.value) = ?1))
          AND NOT ${avoidedSql("f", 1)}
        ORDER BY (lower(f.for_project) = ?1) DESC, f.used DESC, f.captured_at DESC, f.uid DESC
        LIMIT ?2`,
    )
    .all(project.toLowerCase(), n) as Row[];
}

export interface CardInput {
  sheetId: string;
  project: string;
  frames: readonly SheetFrame[];
  patch: string | null;
  library: string;
}

// Stamp, patch line, up to five pinned frame lines and the "More" line, at most 1,500 characters; frame lines drop from the bottom.
export function renderCard(i: CardInput): string {
  const build = (frames: readonly SheetFrame[]): string => {
    const n = frames.length;
    const lines = [
      `Lightwell: ${n} reference${n === 1 ? "" : "s"}, run \`taste why\``,
      `Sheet ${i.sheetId}, session card for "${i.project}". Fields: title | type | mood | palette | why | frame file | image`,
    ];
    if (i.patch) lines.push(i.patch);
    frames.forEach((f, idx) => lines.push(frameLine(idx + 1, f)));
    lines.push(`More: MCP server "lightwell" (search_references, get_reference), or read ${i.library}/INDEX.md`);
    return lines.join("\n");
  };
  let frames = i.frames;
  let text = build(frames);
  while (text.length > CARD_CAP && frames.length > 0) {
    frames = frames.slice(0, -1);
    text = build(frames);
  }
  return text;
}

export interface SessionCard {
  text: string;
  sheet_id: string;
  frames: number;
}

// Saves the card as a sheet so `taste why` can explain it. Returns null when nothing was kept for this project.
export function buildSessionCard(
  db: Database,
  paths: Paths,
  input: { cwd: string; session?: string; harness: Harness; now?: Date },
): SessionCard | null {
  const project = basename(input.cwd) || "project";
  if (project.length < 2) return null;
  const rows = projectRows(db, project, CARD_FRAMES).filter((r) => r.path);
  if (rows.length === 0) return null;
  const now = input.now ?? new Date();
  const all: SheetFrame[] = rows.map((r) => ({
    uid: r.uid,
    title: r.title,
    type: r.type,
    mood: list(r.mood),
    palette: list(r.palette),
    why: buildWhy({ words: [], light: [], used: r.used, pinned: r.strip_title ?? undefined }),
    path: join(paths.library, r.path),
    image: imageFor(paths, r.id),
    score: 0,
  }));
  const patch = patchLine(readLibraryPatch(paths) ?? computePatch(db, { now }));
  for (let attempt = 0; ; attempt++) {
    const sheetId = newSheetId(now);
    const text = renderCard({ sheetId, project: project.replace(/[|<>"\p{Cc}]/gu, " ").slice(0, 60), frames: all, patch, library: paths.library });
    const kept = all.slice(0, text.split("\n").filter((l) => /^\d\. /.test(l)).length);
    try {
      saveSheet(
        paths,
        db,
        {
          sheet: sheetId,
          harness: input.harness,
          event: "SessionStart",
          session: input.session,
          cwd: input.cwd,
          created_at: isoLocal(now),
          frames: kept.map((f) => f.uid),
          scores: kept.map(() => 0),
          chars: text.length,
        },
        text,
      );
    } catch (e) {
      if (e instanceof SheetExistsError && attempt < 8) continue;
      throw e;
    }
    emit(paths, "digest", { gated: false, injected: true, chars: text.length, harness: input.harness, event: "SessionStart" });
    return { text, sheet_id: sheetId, frames: kept.length };
  }
}
