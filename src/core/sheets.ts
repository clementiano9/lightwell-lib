import type { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseDoc, stringifyDoc } from "./frontmatter.ts";
import { writeFileAtomic, writeFileExclusive } from "./fsutil.ts";
import type { Paths } from "./paths.ts";
import { sheetsDir } from "./paths.ts";
import { SHEET_KEY_ORDER, type FM } from "./schema.ts";
import { setMeta } from "../cache/db.ts";

export const HARNESSES = ["claude-code", "codex", "gemini-cli", "cursor", "mcp", "cli"] as const;
export type Harness = (typeof HARNESSES)[number];

// PRD 5.7. `feedback` is an additive key: which verdict the owner gave each frame of this sheet.
export interface SheetMeta {
  sheet: string;
  harness: Harness;
  event: string;
  session?: string;
  cwd?: string;
  task_head?: string;
  created_at: string;
  frames: string[];
  scores: number[];
  chars: number;
  feedback?: Record<string, "used" | "not_this">;
}

export interface SheetDoc {
  meta: SheetMeta;
  text: string;
  path: string;
}

export interface SheetRow {
  id: string;
  created_at: string;
  harness: string;
  event: string;
  session: string | null;
  path: string;
  frames: string[];
  chars: number;
}

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export const SHEET_ID_RE = /^s-\d{8}-\d{6}-[a-z2-7]{4}$/;

// s-YYYYMMDD-HHMMSS-<4 base32>, local time.
export function newSheetId(now: Date, random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = [...random(4)].map((b) => B32[b % 32]).join("");
  return `s-${stamp}-${suffix}`;
}

export const sheetRel = (id: string): string => `sheets/${id.slice(2, 6)}-${id.slice(6, 8)}/${id}.md`;
const sheetAbs = (paths: Paths, id: string): string => join(paths.library, sheetRel(id));

function toFm(meta: SheetMeta): FM {
  const fm: FM = { lightwell: 1, ...meta };
  for (const k of ["session", "cwd", "task_head", "feedback"] as const) if (fm[k] === undefined || fm[k] === "") delete fm[k];
  return fm;
}

export class SheetExistsError extends Error {}

export function saveSheet(paths: Paths, db: Database | null, meta: SheetMeta, text: string): string {
  const file = sheetAbs(paths, meta.sheet);
  mkdirSync(join(file, ".."), { recursive: true });
  if (!writeFileExclusive(file, stringifyDoc(toFm(meta), text.endsWith("\n") ? text : text + "\n", SHEET_KEY_ORDER))) {
    throw new SheetExistsError(`sheet ${meta.sheet} already exists`);
  }
  if (db) upsertRow(db, meta, sheetRel(meta.sheet));
  return file;
}

export function readSheet(paths: Paths, id: string): SheetDoc | null {
  if (!SHEET_ID_RE.test(id)) return null;
  const file = sheetAbs(paths, id);
  try {
    const { data, body } = parseDoc(readFileSync(file, "utf8"));
    const { lightwell: _v, ...meta } = data as FM;
    return { meta: meta as SheetMeta, text: body.replace(/\n$/, ""), path: file };
  } catch {
    return null;
  }
}

// Records the owner's verdict on one frame of a sheet and returns what it was before.
export function setSheetVerdict(paths: Paths, id: string, uid: string, verdict: "used" | "not_this"): "used" | "not_this" | null {
  const doc = readSheet(paths, id);
  if (!doc) return null;
  const prior = doc.meta.feedback?.[uid] ?? null;
  const meta: SheetMeta = { ...doc.meta, feedback: { ...(doc.meta.feedback ?? {}), [uid]: verdict } };
  writeFileAtomic(doc.path, stringifyDoc(toFm(meta), doc.text + "\n", SHEET_KEY_ORDER));
  return prior;
}

function upsertRow(db: Database, m: SheetMeta, rel: string): void {
  db.query("INSERT OR REPLACE INTO sheets(id, created_at, harness, event, session, path, frames, chars) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
    m.sheet,
    m.created_at,
    m.harness,
    m.event,
    m.session ?? null,
    rel,
    JSON.stringify(m.frames),
    m.chars,
  );
}

function monthDirs(paths: Paths): string[] {
  try {
    return readdirSync(sheetsDir(paths)).filter((n) => /^\d{4}-\d{2}$/.test(n)).sort();
  } catch {
    return [];
  }
}

// Brings the sheets table in line with the sheets folder; cheap when no month folder changed.
export function syncSheets(db: Database, paths: Paths): void {
  const months = monthDirs(paths);
  // The file count rides along with the folder's mtime: two writes inside one clock tick leave the mtime unchanged.
  const sig = months.map((m) => `${m}:${statSync(join(sheetsDir(paths), m)).mtimeMs}:${readdirSync(join(sheetsDir(paths), m)).length}`).join("|");
  const old = db.query("SELECT value FROM meta WHERE key = 'sheets_sig'").get() as { value: string } | null;
  if (old?.value === sig) return;
  const known = new Set((db.query("SELECT id FROM sheets").all() as Array<{ id: string }>).map((r) => r.id));
  const onDisk = new Set<string>();
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const m of months) {
      for (const name of readdirSync(join(sheetsDir(paths), m))) {
        if (!name.endsWith(".md") || name.startsWith(".")) continue;
        const id = name.slice(0, -3);
        onDisk.add(id);
        if (known.has(id)) continue;
        const doc = readSheet(paths, id);
        if (doc) upsertRow(db, doc.meta, sheetRel(id));
      }
    }
    for (const id of known) if (!onDisk.has(id)) db.query("DELETE FROM sheets WHERE id = ?").run(id);
    setMeta(db, "sheets_sig", sig);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function listSheets(db: Database, paths: Paths, opts: { limit?: number; before?: string } = {}): { items: SheetRow[]; next: string | null } {
  syncSheets(db, paths);
  const limit = Math.max(1, Math.min(opts.limit ?? 30, 100));
  // Newest first by time, then by arrival: ids end in random letters, so two sheets made in one second would otherwise swap.
  const rows = db
    .query(
      `SELECT id, created_at, harness, event, session, path, frames, chars FROM sheets
        ${opts.before ? "WHERE (created_at, rowid) < (SELECT created_at, rowid FROM sheets WHERE id = ?)" : ""}
        ORDER BY created_at DESC, rowid DESC LIMIT ${limit + 1}`,
    )
    .all(...(opts.before ? [opts.before] : [])) as Array<Omit<SheetRow, "frames"> & { frames: string }>;
  const page = rows.slice(0, limit).map((r) => ({ ...r, frames: JSON.parse(r.frames) as string[] }));
  return { items: page, next: rows.length > limit ? page[page.length - 1]!.id : null };
}

export function latestSheetId(db: Database, paths: Paths, opts: { harness?: string } = {}): string | null {
  syncSheets(db, paths);
  const row = db.query(`SELECT id FROM sheets ${opts.harness ? "WHERE harness = ?" : ""} ORDER BY created_at DESC, rowid DESC LIMIT 1`).get(...(opts.harness ? [opts.harness] : [])) as { id: string } | null;
  return row?.id ?? null;
}
