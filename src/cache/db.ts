import { Database } from "bun:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { dbPath, type Paths } from "../core/paths.ts";
import { SCHEMA_VERSION } from "../core/schema.ts";

// PRD 6. frames.tags_removed is an additive column so the vocabulary can count owner overrides.
const TABLES = [
  `CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS frames(uid TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, path TEXT NOT NULL, type TEXT NOT NULL,
    state TEXT NOT NULL, enrich_done INTEGER, title TEXT, captured_at TEXT, captured_via TEXT, url TEXT,
    temperature REAL, brightness REAL, grain REAL, saturation REAL, palette TEXT, palette_lab BLOB,
    mood TEXT, tags TEXT, tags_owner TEXT, strips TEXT, for_project TEXT, cloud TEXT,
    used INTEGER DEFAULT 0, not_this INTEGER DEFAULT 0, opened INTEGER DEFAULT 0, last_opened TEXT,
    sweep_last TEXT, mtime_ms INTEGER, sha256 TEXT, tags_removed TEXT)`,
  `CREATE INDEX IF NOT EXISTS frames_captured ON frames(captured_at DESC, uid DESC)`,
  `CREATE INDEX IF NOT EXISTS frames_path ON frames(path)`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS frames_fts USING fts5(uid UNINDEXED, title, note, tags, mood, palette_names, summary,
    text_seen, page, transcript, source, tokenize='porter unicode61 remove_diacritics 2')`,
  `CREATE TABLE IF NOT EXISTS vectors(uid TEXT, kind TEXT CHECK(kind IN ('image','text')), model TEXT, dims INTEGER, v BLOB,
    PRIMARY KEY(uid, kind))`,
  `CREATE TABLE IF NOT EXISTS strips(slug TEXT PRIMARY KEY, title TEXT, pinned INTEGER, ord INTEGER, by TEXT, fixer TEXT, path TEXT)`,
  `CREATE TABLE IF NOT EXISTS sheets(id TEXT PRIMARY KEY, created_at TEXT, harness TEXT, event TEXT, session TEXT, path TEXT,
    frames TEXT, chars INTEGER)`,
  `CREATE TABLE IF NOT EXISTS jobs(uid TEXT, stage TEXT, status TEXT, attempts INTEGER, next_at TEXT, error TEXT,
    PRIMARY KEY(uid, stage))`,
  `CREATE TABLE IF NOT EXISTS vocab(term TEXT PRIMARY KEY, owner INTEGER, auto INTEGER, overridden INTEGER)`,
];

const TABLE_NAMES = ["meta", "frames", "frames_fts", "vectors", "strips", "sheets", "jobs", "vocab"];

function removeDbFiles(file: string): void {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(file + suffix, { force: true });
}

function configure(db: Database): void {
  db.exec("PRAGMA busy_timeout = 2000");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
}

function currentVersion(db: Database): number {
  const row = db.query("PRAGMA user_version").get() as { user_version: number };
  return row.user_version;
}

function createSchema(db: Database): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (currentVersion(db) !== SCHEMA_VERSION) {
      for (const t of TABLE_NAMES) db.exec(`DROP TABLE IF EXISTS ${t}`);
    }
    for (const sql of TABLES) db.exec(sql);
    db.query("INSERT OR REPLACE INTO meta(key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

function open(file: string): Database {
  const db = new Database(file, { create: true });
  try {
    configure(db);
    if (currentVersion(db) !== SCHEMA_VERSION) createSchema(db);
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

// The cache is disposable: an unreadable file is deleted and rebuilt instead of surfacing an error.
export function openDb(paths: Paths): Database {
  mkdirSync(paths.cache, { recursive: true });
  const file = dbPath(paths);
  try {
    return open(file);
  } catch (e) {
    const msg = (e as Error).message;
    if (!/not a database|malformed|corrupt|disk image/i.test(msg)) throw e;
    removeDbFiles(file);
    return open(file);
  }
}

export function deleteDb(paths: Paths): void {
  removeDbFiles(dbPath(paths));
}

export function setMeta(db: Database, key: string, value: string): void {
  db.query("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)").run(key, value);
}

export function getMeta(db: Database, key: string): string | null {
  const row = db.query("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | null;
  return row ? row.value : null;
}

export function hasFts5(): boolean {
  try {
    const db = new Database(":memory:");
    db.exec("CREATE VIRTUAL TABLE t USING fts5(a)");
    db.close();
    return true;
  } catch {
    return false;
  }
}
