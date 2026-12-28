// Which frames should have search vectors in the cache, judged from the frame alone.
import type { FM } from "./schema.ts";

// A frame the pipeline has not reached yet is the worker's job, not a gap.
export function wantsVectors(fm: FM): boolean {
  const st = fm.enrich?.stages?.vector;
  return typeof st === "string" && st !== "skip:nothing-to-embed";
}

export function hasWantedVectors(fm: FM, kinds: ReadonlySet<string> | undefined): boolean {
  return !!kinds?.has("text") && (!fm.assets?.thumb || kinds.has("image"));
}
