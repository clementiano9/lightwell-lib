import { writeIndex } from "../core/index-md.ts";
import { writeLibraryPatch } from "../core/patch.ts";
import { writeStripPatches } from "../core/strips.ts";
import type { Daemon } from "./context.ts";

// Files derived from the frames: INDEX.md, PATCH.md and the patch block of each pinned group.
// Same frames in, same bytes out, so running this twice changes nothing.
export function rebuildDerived(d: Daemon): void {
  writeIndex(d.db, d.paths);
  const now = d.now();
  writeLibraryPatch(d.db, d.paths, now);
  writeStripPatches(d.db, d.paths, now);
}
