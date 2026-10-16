import type { Database, SQLQueryBindings } from "bun:sqlite";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseDoc } from "../core/frontmatter.ts";
import { parseFrameText, splitBody } from "../core/frame.ts";
import { sha256Bytes } from "../core/fsutil.ts";
import { listFrameFiles, listStripFiles } from "../core/library.ts";
import { framesDir, stripsDir, type Paths } from "../core/paths.ts";
import { formatIssues, validateFrame, validateStrip, type FM, type Issue } from "../core/schema.ts";
import { rebuildVocab } from "../core/vocabulary.ts";
import { setMeta } from "./db.ts";

export interface InvalidFile {
  file: string;
  issues: Issue[];
  message: string;
}

export interface SyncResult {
  total: number;
  indexed: number;
  removed: number;
  invalid: InvalidFile[];
}

const json = (v: unknown) => JSON.stringify(v ?? []);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);

interface FtsRow {
  title: string;
  note: string;
  tags: string;
  mood: string;
  palette_names: string;
  summary: string;
  text_seen: string;
  page: string;
  transcript: string;
  source: string;
}

function ftsFor(fm: FM, body: string): FtsRow {
  const parts = splitBody(body);
  const textual = fm.type === "text" || fm.type === "prompt";
  const src = fm.source ?? {};
  return {
    title: String(fm.title ?? ""),
    note: String(fm.note ?? ""),
    tags: list(fm.tags).join(" "),
    mood: list(fm.mood).join(" "),
    palette_names: list(fm.palette_names).join(" "),
    summary: String(fm.summary ?? ""),
    text_seen: [parts.text_seen, textual ? parts.preamble : ""].filter(Boolean).join("\n"),
    page: parts.page,
    transcript: parts.transcript,
    source: [src.url, src.app, src.context, fm.for].filter((x) => typeof x === "string" && x).join(" "),
  };
}

export function upsertFrame(db: Database, rel: string, fm: FM, body: string, mtimeMs: number, fileSha: string): void {
  const uid = String(fm.uid);
  const id = rel.slice(rel.lastIndexOf("/") + 1).replace(/\.md$/, "");
  const light = (fm.light ?? {}) as Record<string, unknown>;
  const values = [
    uid,
    id,
    rel,
    fm.type,
    fm.state,
    fm.enrich?.done ? 1 : 0,
    fm.title,
    fm.captured_at,
    fm.captured_via,
    fm.source?.url ?? null,
    num(light.temperature),
    num(light.brightness),
    num(light.grain),
    num(light.saturation),
    json(fm.palette),
    json(fm.mood),
    json(fm.tags),
    json(fm.tags_owner),
    json(fm.strips),
    fm.for ?? null,
    fm.cloud ?? "off",
    fm.feedback?.used ?? 0,
    fm.feedback?.not_this ?? 0,
    fm.seen?.opened ?? 0,
    fm.seen?.last_opened ?? null,
    fm.sweep?.last ?? null,
    mtimeMs,
    fileSha,
    json(fm.tags_removed),
  ];
  const old = db.query("SELECT rowid AS r FROM frames WHERE uid = ?").get(uid) as { r: number } | null;
  let rowid: number;
  if (old) {
    rowid = old.r;
    db.query(
      `UPDATE frames SET uid=?, id=?, path=?, type=?, state=?, enrich_done=?, title=?, captured_at=?, captured_via=?, url=?,
        temperature=?, brightness=?, grain=?, saturation=?, palette=?, mood=?, tags=?, tags_owner=?, strips=?, for_project=?, cloud=?,
        used=?, not_this=?, opened=?, last_opened=?, sweep_last=?, mtime_ms=?, sha256=?, tags_removed=? WHERE rowid = ?`,
    ).run(...(values as SQLQueryBindings[]), rowid);
    db.query("DELETE FROM frames_fts WHERE rowid = ?").run(rowid);
  } else {
    const res = db
      .query(
        `INSERT INTO frames(uid, id, path, type, state, enrich_done, title, captured_at, captured_via, url,
          temperature, brightness, grain, saturation, palette, mood, tags, tags_owner, strips, for_project, cloud,
          used, not_this, opened, last_opened, sweep_last, mtime_ms, sha256, tags_removed)
          VALUES (${values.map(() => "?").join(", ")})`,
      )
      .run(...(values as SQLQueryBindings[]));
    rowid = Number(res.lastInsertRowid);
  }
  const f = ftsFor(fm, body);
  db.query(
    `INSERT INTO frames_fts(rowid, uid, title, note, tags, mood, palette_names, summary, text_seen, page, transcript, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(rowid, uid, f.title, f.note, f.tags, f.mood, f.palette_names, f.summary, f.text_seen, f.page, f.transcript, f.source);
}

export function removeByPath(db: Database, rel: string): boolean {
  const row = db.query("SELECT rowid AS r, uid FROM frames WHERE path = ?").get(rel) as { r: number; uid: string } | null;
  if (!row) return false;
  db.query("DELETE FROM frames_fts WHERE rowid = ?").run(row.r);
  db.query("DELETE FROM frames WHERE rowid = ?").run(row.r);
  db.query("DELETE FROM vectors WHERE uid = ?").run(row.uid);
  db.query("DELETE FROM jobs WHERE uid = ?").run(row.uid);
  return true;
}

const badKey = (rel: string) => `bad:${rel}`;

function rememberBad(db: Database, rel: string, mtimeMs: number, issues: Issue[]): void {
  setMeta(db, badKey(rel), JSON.stringify({ m: mtimeMs, issues }));
}

// Reads one frame file into the cache. Returns the problems found, or null when it was indexed.
export function indexFile(db: Database, paths: Paths, rel: string): InvalidFile | null {
  const full = join(paths.library, rel);
  let raw: string;
  let mtimeMs: number;
  try {
    mtimeMs = statSync(full).mtimeMs;
    raw = readFileSync(full, "utf8");
  } catch (e) {
    removeByPath(db, rel);
    return { file: rel, issues: [], message: (e as Error).message };
  }
  const reject = (issues: Issue[]): InvalidFile => {
    removeByPath(db, rel);
    rememberBad(db, rel, mtimeMs, issues);
    return { file: rel, issues, message: formatIssues(issues) };
  };
  let doc;
  try {
    doc = parseFrameText(raw);
  } catch (e) {
    return reject([{ path: "", message: (e as Error).message }]);
  }
  const issues = validateFrame(doc.fm);
  if (issues.length) return reject(issues);
  const clash = db.query("SELECT path FROM frames WHERE uid = ? AND path != ?").get(doc.fm.uid, rel) as { path: string } | null;
  if (clash) return reject([{ path: "uid", message: `uid ${doc.fm.uid} is also used by ${clash.path}` }]);
  const stale = db.query("SELECT uid FROM frames WHERE path = ? AND uid != ?").get(rel, doc.fm.uid) as { uid: string } | null;
  if (stale) removeByPath(db, rel);
  db.query("DELETE FROM meta WHERE key = ?").run(badKey(rel));
  upsertFrame(db, rel, doc.fm, doc.body, mtimeMs, sha256Bytes(raw));
  return null;
}

function stripFileSig(paths: Paths): string {
  const parts: string[] = [];
  for (const f of listStripFiles(paths)) {
    try {
      parts.push(`${f}:${statSync(join(stripsDir(paths), f)).mtimeMs}`);
    } catch {
      /* vanished */
    }
  }
  return parts.join("|");
}

function syncStrips(db: Database, paths: Paths): void {
  const rows: Array<[string, string, number, number, string, string | null, string]> = [];
  for (const f of listStripFiles(paths)) {
    try {
      const { data } = parseDoc(readFileSync(join(stripsDir(paths), f), "utf8"));
      if (validateStrip(data).length) continue;
      rows.push([String(data.slug), String(data.title), data.pinned ? 1 : 0, Number(data.order), String(data.by), (data.fixer as string | null) ?? null, `strips/${f}`]);
    } catch {
      /* unreadable strip files are doctor's business */
    }
  }
  db.exec("DELETE FROM strips");
  const ins = db.query("INSERT OR REPLACE INTO strips(slug, title, pinned, ord, by, fixer, path) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (const r of rows) ins.run(...r);
}

function knownBad(db: Database): Map<string, { m: number; issues: Issue[] }> {
  const out = new Map<string, { m: number; issues: Issue[] }>();
  for (const r of db.query("SELECT key, value FROM meta WHERE key LIKE 'bad:%'").all() as Array<{ key: string; value: string }>) {
    try {
      out.set(r.key.slice(4), JSON.parse(r.value));
    } catch {
      /* ignore a damaged note; the file will be re-read */
    }
  }
  return out;
}

// Brings the cache in line with the files on disk using mtimes. A run with nothing to do writes nothing.
export function syncCache(db: Database, paths: Paths, opts: { touch?: boolean } = {}): SyncResult {
  const onDisk = new Map<string, number>();
  for (const n of listFrameFiles(paths)) {
    try {
      onDisk.set(`frames/${n}`, statSync(join(framesDir(paths), n)).mtimeMs);
    } catch {
      /* vanished between listing and stat */
    }
  }
  const cached = new Map<string, number>();
  for (const r of db.query("SELECT path, mtime_ms FROM frames").all() as Array<{ path: string; mtime_ms: number }>) cached.set(r.path, r.mtime_ms);
  const bad = knownBad(db);

  const invalid: InvalidFile[] = [];
  const toIndex: string[] = [];
  for (const [rel, mtime] of onDisk) {
    if (cached.get(rel) === mtime) continue;
    const b = bad.get(rel);
    if (b && b.m === mtime) invalid.push({ file: rel, issues: b.issues, message: formatIssues(b.issues) });
    else toIndex.push(rel);
  }
  const gone = [...cached.keys()].filter((rel) => !onDisk.has(rel));
  const goneBad = [...bad.keys()].filter((rel) => !onDisk.has(rel));
  const sig = stripFileSig(paths);
  const stripsChanged = (db.query("SELECT value FROM meta WHERE key = 'strips_sig'").get() as { value: string } | null)?.value !== sig;

  if (!toIndex.length && !gone.length && !goneBad.length && !stripsChanged && !opts.touch) {
    return { total: cached.size, indexed: 0, removed: 0, invalid };
  }

  let indexed = 0;
  let removed = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const rel of toIndex) {
      const problem = indexFile(db, paths, rel);
      if (problem) invalid.push(problem);
      else indexed++;
    }
    for (const rel of gone) if (removeByPath(db, rel)) removed++;
    for (const rel of goneBad) db.query("DELETE FROM meta WHERE key = ?").run(badKey(rel));
    if (indexed || removed) rebuildVocab(db);
    if (stripsChanged) {
      syncStrips(db, paths);
      setMeta(db, "strips_sig", sig);
    }
    if (opts.touch) setMeta(db, "last_reindex", new Date().toISOString());
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  const total = (db.query("SELECT count(*) AS n FROM frames").get() as { n: number }).n;
  return { total, indexed, removed, invalid };
}

// After a write by this process: refresh one row without a directory scan. Never throws.
export function indexOne(db: Database, paths: Paths, rel: string): void {
  const sig = () => {
    const r = db.query("SELECT tags, tags_owner, tags_removed FROM frames WHERE path = ?").get(rel) as Record<string, string> | null;
    return r ? `${r.tags}|${r.tags_owner}|${r.tags_removed}` : "";
  };
  try {
    db.exec("BEGIN IMMEDIATE");
    try {
      const before = sig();
      indexFile(db, paths, rel);
      if (sig() !== before) rebuildVocab(db);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } catch {
    /* the cache is derivable; a missed update is repaired by the next sync */
  }
}
