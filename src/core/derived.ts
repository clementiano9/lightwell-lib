import type { Database } from "bun:sqlite";
import { writeIndex } from "./index-md.ts";
import { writeLibraryPatch } from "./patch.ts";
import type { Paths } from "./paths.ts";
import { writeStripPatches } from "./strips.ts";

// INDEX.md names PATCH.md as the style tokens, so the two are always written together, followed by the patch block of
// each pinned group. Same frames in, same bytes out.
export function writeDerived(db: Database, paths: Paths, now = new Date()): { file: string; lines: number } {
  const index = writeIndex(db, paths);
  writeLibraryPatch(db, paths, now);
  writeStripPatches(db, paths, now);
  return index;
}
