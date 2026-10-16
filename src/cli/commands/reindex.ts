import type { FlagSpec } from "../args.ts";
import { EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { full: "bool", "enrich-missing": "bool" };

export default async function reindex(ctx: Ctx): Promise<number> {
  const { openDb, deleteDb } = await import("../../cache/db.ts");
  const { syncCache } = await import("../../cache/indexer.ts");
  const { writeIndex } = await import("../../core/index-md.ts");
  const { ensureLibrary } = await import("../../core/library.ts");

  ensureLibrary(ctx.paths);
  if (ctx.bool("full")) deleteDb(ctx.paths);
  const db = openDb(ctx.paths);
  try {
    const sync = syncCache(db, ctx.paths, { touch: true });
    let enrichMissing = 0;
    if (ctx.bool("enrich-missing")) {
      const { drain } = await import("../../enrich/queue.ts");
      enrichMissing = (await drain(ctx.paths, { mode: "missing", db })).processed;
    }
    const index = writeIndex(db, ctx.paths);
    const { writeLibraryPatch } = await import("../../core/patch.ts");
    const { writeStripPatches } = await import("../../core/strips.ts");
    writeLibraryPatch(db, ctx.paths);
    writeStripPatches(db, ctx.paths);
    const report = {
      frames: sync.total,
      indexed: sync.indexed,
      removed: sync.removed,
      invalid: sync.invalid.length,
      invalid_files: sync.invalid.map((i) => ({ file: i.file, message: i.message })),
      index: index.file,
      enrich_missing: enrichMissing,
    };
    if (ctx.json) ctx.print(report);
    else {
      ctx.out(`reindexed ${sync.total} frames (${sync.indexed} read, ${sync.removed} removed, ${sync.invalid.length} invalid)`);
      for (const i of sync.invalid) ctx.err(`invalid: ${i.file}: ${i.message}`);
    }
    return sync.invalid.length ? EXIT.partial : EXIT.ok;
  } finally {
    db.close();
  }
}
