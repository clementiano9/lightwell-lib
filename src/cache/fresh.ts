import type { Database } from "bun:sqlite";
import type { Paths } from "../core/paths.ts";
import { openDb } from "./db.ts";
import { indexOne, syncCache, type SyncResult } from "./indexer.ts";

// Opens the cache and brings it up to date with the files (edits made outside Lightwell included).
export function openFresh(paths: Paths): { db: Database; sync: SyncResult } {
  const db = openDb(paths);
  try {
    return { db, sync: syncCache(db, paths) };
  } catch (e) {
    db.close();
    throw e;
  }
}

// After this process wrote a frame: refresh its cache row. Never throws, the cache is derivable.
export function touchCache(paths: Paths, rel: string): void {
  try {
    const db = openDb(paths);
    try {
      indexOne(db, paths, rel);
    } finally {
      db.close();
    }
  } catch {
    /* repaired by the next sync */
  }
}
