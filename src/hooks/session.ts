import type { Database } from "bun:sqlite";
import { closeSync, openSync, readSync, readdirSync, type Dirent } from "node:fs";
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
const SCAN_MS = 45;
const SCAN_ENTRIES = 600;
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "target", "Pods", "venv", "__pycache__", "Library", "Applications"]);
const UI_FILE = /\.(css|scss|html?|svelte|vue|astro)$|^tailwind\.config\./i;
const UI_PACKAGE = /"(react|react-dom|vue|svelte|astro|next)"\s*:/;

function head(file: string, bytes: number): string {
  let fd: number | null = null;
  try {
    fd = openSync(file, "r");
    const buf = Buffer.alloc(bytes);
    return buf.toString("utf8", 0, readSync(fd, buf, 0, bytes, 0));
  } catch {
    return "";
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

// PRD 5.13: stylesheets, HTML, Tailwind config, SwiftUI or Compose sources, or a package.json that names a UI framework,
// in the folder or one level below, found within a small time budget.
export function looksLikeUiWork(cwd: string): boolean {
  const t0 = performance.now();
  let seen = 0;
  let sources = 0;
  const level: string[] = [cwd];
  for (let depth = 0; depth < 2; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      let entries: Dirent[];
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (++seen > SCAN_ENTRIES || performance.now() - t0 > SCAN_MS) return false;
        if (e.isDirectory()) {
          if (!e.name.startsWith(".") && !SKIP_DIRS.has(e.name) && !e.name.endsWith(".app")) next.push(join(dir, e.name));
          continue;
        }
        if (UI_FILE.test(e.name)) return true;
        if (e.name === "package.json" && UI_PACKAGE.test(head(join(dir, e.name), 65_536))) return true;
        if (sources < 6 && (e.name.endsWith(".swift") || e.name.endsWith(".kt"))) {
          sources++;
          const text = head(join(dir, e.name), 4096);
          if (e.name.endsWith(".swift") ? /import SwiftUI/.test(text) : /androidx\.compose|@Composable/.test(text)) return true;
        }
      }
    }
    level.splice(0, level.length, ...next);
  }
  return false;
}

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

// Frames kept for this project come first, then the most used frames of the owner's pinned groups.
function pinnedRows(db: Database, project: string, n: number): Row[] {
  return db
    .query(
      `SELECT f.uid, f.id, f.title, f.type, f.mood, f.palette, f.path, f.used, f.for_project,
              (SELECT s.title FROM json_each(f.strips) j JOIN strips s ON s.slug = j.value WHERE s.pinned = 1 ORDER BY s.ord LIMIT 1) AS strip_title
         FROM frames f
        WHERE (lower(f.for_project) = ?1
           OR EXISTS (SELECT 1 FROM json_each(f.strips) j JOIN strips s ON s.slug = j.value WHERE s.pinned = 1))
          AND NOT ${avoidedSql("f", 1)}
        ORDER BY (lower(f.for_project) = ?1) DESC, f.used DESC, f.captured_at DESC, f.uid DESC
        LIMIT ?2`,
    )
    .all(project.toLowerCase(), n) as Row[];
}

export function hasProject(db: Database, cwd: string): boolean {
  const name = basename(cwd).toLowerCase();
  if (name.length < 2) return false;
  return !!(db.query("SELECT 1 FROM frames WHERE lower(for_project) = ? LIMIT 1").get(name) ?? db.query("SELECT 1 FROM strips WHERE lower(slug) = ? LIMIT 1").get(name));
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

export const hasFrames = (db: Database): boolean => !!db.query("SELECT 1 FROM frames LIMIT 1").get();

// One line for a UI folder when the library has frames but nothing is pinned or kept for the project, so there is no card of frames.
// It names the two ways to pull references; under the card cap whatever the library path, which is dropped when it would not fit.
export function pullLine(library: string): string {
  const how = 'Pull references with MCP search_references or taste digest --for "<task>"';
  const line = `Lightwell library: ${library}. ${how}`;
  return line.length <= CARD_CAP ? line : `Lightwell library is ready. ${how}`;
}

export interface SessionCard {
  text: string;
  sheet_id: string;
  frames: number;
}

// Saves the card as a sheet so `taste why` can explain it. Returns null when the library has nothing pinned to hand over.
export function buildSessionCard(
  db: Database,
  paths: Paths,
  input: { cwd: string; session?: string; harness: Harness; now?: Date },
): SessionCard | null {
  const project = basename(input.cwd) || "project";
  const rows = pinnedRows(db, project, CARD_FRAMES).filter((r) => r.path);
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
