import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseFrameText } from "./frame.ts";
import { sha256File } from "./fsutil.ts";
import type { IngestResult } from "./ingest.ts";
import { isInside, type Paths } from "./paths.ts";
import type { CapturedVia } from "./schema.ts";

// The menu bar icon and Finder: the ways in where the owner hands over a file that already has a place of its own.
const HANDED_OVER: ReadonlySet<CapturedVia> = new Set<CapturedVia>(["drop", "finder"]);

export const movesOriginal = (via: CapturedVia | undefined): boolean => via !== undefined && HANDED_OVER.has(via);

export type TrashResult = { trashed: true } | { trashed: false; reason: string };

// Moves the file the owner added to the Trash, only once the library copy is proven to hold the same bytes. Never deletes.
export async function trashOriginal(paths: Paths, kept: IngestResult, source: string): Promise<TrashResult> {
  const src = resolve(source);
  const stay = (reason: string): TrashResult => ({ trashed: false, reason });
  try {
    if (!lstatSync(src).isFile()) return stay("it is a link, not a file");
    if (isInside(realpathSync(src), realpathSync(paths.library))) return stay("it is inside the library");
    const rel = (parseFrameText(readFileSync(kept.path, "utf8")).fm as { assets?: { original?: string | null } }).assets?.original;
    const copy = rel ? join(paths.library, rel) : null;
    if (!copy || !existsSync(copy) || sha256File(copy) !== sha256File(src)) return stay("the saved copy could not be verified");

    const proc = Bun.spawn([process.env.TASTE_TRASH_BIN || "/usr/bin/trash", src], { stdin: "ignore", stdout: "ignore", stderr: "pipe" });
    const [err] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
    // The exit code alone is not proof: without -s the tool can report success after a failed move.
    return existsSync(src) ? stay(err.trim().split("\n")[0] || "macOS did not move it") : { trashed: true };
  } catch (e) {
    return stay((e as Error).message);
  }
}
