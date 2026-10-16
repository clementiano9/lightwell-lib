import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { from: "string", "note-map": "string", "dry-run": "bool", "no-enrich": "bool" };

// Small imports are developed on the spot (nothing else is running); a big one is left to the daemon or `taste enrich --drain`.
const INLINE_ENRICH_LIMIT = 20;

function csvFiles(source: string): string[] {
  let st;
  try {
    st = statSync(source);
  } catch {
    throw new CliError(EXIT.notFound, `no such file or folder: ${source}`);
  }
  if (!st.isDirectory()) return [source];
  const files = readdirSync(source)
    .filter((n) => /\.csv$/i.test(n) && !n.startsWith("."))
    .sort()
    .map((n) => join(source, n));
  if (files.length === 0) throw new CliError(EXIT.notFound, `no .csv files in ${source} (unzip the export first)`);
  return files;
}

async function importBookmarkCsv(ctx: Ctx, source: string, from: "raindrop-csv" | "pocket-csv"): Promise<number> {
  const { importBookmarks } = await import("../../core/import/bookmarks.ts");
  const parse =
    from === "raindrop-csv"
      ? (await import("../../core/import/raindrop.ts")).parseRaindropCsv
      : (await import("../../core/import/pocket.ts")).parsePocketCsv;
  const rows = csvFiles(source).flatMap((f) => parse(readFileSync(f, "utf8")));
  const dryRun = ctx.bool("dry-run");
  if (!dryRun) (await import("../../core/library.ts")).ensureLibrary(ctx.paths);

  const { openDb } = await import("../../cache/db.ts");
  const { syncCache } = await import("../../cache/indexer.ts");
  let db: ReturnType<typeof openDb> | null = null;
  const known = new Set<string>();
  try {
    db = openDb(ctx.paths);
    syncCache(db, ctx.paths);
    for (const r of db.query("SELECT url FROM frames WHERE url IS NOT NULL AND url != ''").all() as Array<{ url: string }>) known.add(r.url);
  } catch {
    /* without the cache the 5 minute capture ledger still stops repeats within a run */
  }

  const report = importBookmarks(ctx.paths, rows, { dryRun, known });
  let enriched = 0;
  let waiting = 0;
  if (!dryRun && report.imported > 0) {
    const { daemonStatus } = await import("../../daemon/client.ts");
    if (ctx.bool("no-enrich") || (await daemonStatus(ctx.paths)).running) waiting = report.imported;
    else if (report.imported > INLINE_ENRICH_LIMIT) waiting = report.imported;
    else {
      const { enrichFrame } = await import("../../enrich/pipeline.ts");
      for (const path of report.imported_paths) {
        try {
          await enrichFrame(ctx.paths, path, { db: db ?? undefined, retryErrors: true });
          enriched++;
        } catch (e) {
          ctx.err(`kept, but enrichment stopped: ${(e as Error).message}`);
        }
      }
    }
    try {
      if (db) {
        syncCache(db, ctx.paths);
        (await import("../../core/derived.ts")).writeDerived(db, ctx.paths);
      }
    } catch {
      /* repaired by the next sync and reindex */
    }
  }
  db?.close();

  const { items, imported_paths: _paths, ...counts } = report;
  if (ctx.json) ctx.print({ ...counts, enriched, dry_run: dryRun, files: csvFiles(source).length, items });
  else if (!ctx.quiet) {
    ctx.out(`${dryRun ? "would import" : "imported"} ${report.imported}, duplicates ${report.duplicates}, skipped ${report.skipped}, errors ${report.errors}`);
    if (report.tags_skipped) ctx.out(`${report.tags_skipped} tag(s) left out (more than 7 or longer than 3 words)`);
    if (waiting) ctx.out(`${waiting} frame(s) are waiting to be developed: the daemon does it, or run taste enrich --drain`);
    for (const i of items) if (i.status === "error" || i.status === "skipped") ctx.err(`${i.status}: ${i.file}: ${i.reason}`);
  }
  if (report.errors > 0) return report.imported > 0 ? EXIT.partial : EXIT.error;
  return EXIT.ok;
}

export default async function importCmd(ctx: Ctx): Promise<number> {
  const source = ctx.args[0];
  if (!source) throw new CliError(EXIT.usage, "usage: taste import <dir or file> --from folder|raindrop-csv|pocket-csv [--note-map <json>] [--dry-run] [--no-enrich]");
  const from = ctx.str("from") ?? "folder";
  if (from === "raindrop-csv" || from === "pocket-csv") return importBookmarkCsv(ctx, source, from);
  if (from !== "folder") throw new CliError(EXIT.usage, "--from must be folder, raindrop-csv or pocket-csv");

  const { importFolder, loadNoteMap } = await import("../../core/import/folder.ts");
  const mapFile = ctx.str("note-map");
  const dryRun = ctx.bool("dry-run");
  if (!dryRun) (await import("../../core/library.ts")).ensureLibrary(ctx.paths);
  const report = importFolder(ctx.paths, source, { noteMap: mapFile ? loadNoteMap(mapFile) : undefined, dryRun });

  if (!dryRun && report.imported > 0) {
    const { openDb } = await import("../../cache/db.ts");
    const { syncCache } = await import("../../cache/indexer.ts");
    try {
      const db = openDb(ctx.paths);
      syncCache(db, ctx.paths);
      (await import("../../core/derived.ts")).writeDerived(db, ctx.paths);
      db.close();
    } catch {
      /* repaired by the next sync and reindex */
    }
  }

  const { items, ...counts } = report;
  if (ctx.json) ctx.print({ ...counts, dry_run: dryRun, items });
  else if (!ctx.quiet) {
    ctx.out(`${dryRun ? "would import" : "imported"} ${report.imported}, duplicates ${report.duplicates}, skipped ${report.skipped}, errors ${report.errors}`);
    for (const i of items) if (i.status === "error") ctx.err(`error: ${i.file}: ${i.reason}`);
  }
  if (report.errors > 0) return report.imported > 0 ? EXIT.partial : EXIT.error;
  return EXIT.ok;
}
