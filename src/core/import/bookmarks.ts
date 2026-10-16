import { CliError, EXIT } from "../errors.ts";
import { applyTagOps } from "../edit.ts";
import { updateFrameFile } from "../frame.ts";
import { ingest, normalizeUrl } from "../ingest.ts";
import type { Paths } from "../paths.ts";
import { MAX_TAGS } from "../schema.ts";
import { isValidTag, normalizeTag } from "../vocabulary.ts";
import type { ImportItem, ImportReport } from "./folder.ts";

export interface BookmarkRow {
  url: string;
  title?: string;
  note?: string;
  tags: string[];
  capturedAt?: Date;
  context?: string;
  // Where the row came from in the file, for messages.
  line: number;
}

export interface BookmarkReport extends ImportReport {
  tags_skipped: number;
  imported_uids: string[];
  imported_paths: string[];
}

export class NotThisFormat extends CliError {
  constructor(message: string) {
    super(EXIT.usage, message);
  }
}

// A frame holds at most MAX_TAGS owner tags of one to three words; whatever does not fit is dropped and counted.
function usableTags(tags: readonly string[]): { keep: string[]; skipped: number } {
  const keep: string[] = [];
  let skipped = 0;
  for (const raw of tags) {
    const tag = normalizeTag(raw);
    if (!tag) continue;
    if (!isValidTag(tag) || keep.length >= MAX_TAGS) {
      skipped++;
      continue;
    }
    if (!keep.includes(tag)) keep.push(tag);
  }
  return { keep, skipped };
}

export function importBookmarks(
  paths: Paths,
  rows: readonly BookmarkRow[],
  opts: { dryRun?: boolean; known?: Set<string>; now?: Date } = {},
): BookmarkReport {
  const known = opts.known ?? new Set<string>();
  const report: BookmarkReport = { imported: 0, duplicates: 0, skipped: 0, errors: 0, items: [], tags_skipped: 0, imported_uids: [], imported_paths: [] };
  const push = (item: ImportItem) => report.items.push(item);

  for (const row of rows) {
    const label = row.url || `row ${row.line}`;
    let url: string;
    try {
      url = normalizeUrl(row.url);
    } catch {
      report.skipped++;
      push({ file: label, status: "skipped", reason: row.url ? "not an http or https address" : "no address in the row" });
      continue;
    }
    if (known.has(url)) {
      report.duplicates++;
      push({ file: url, status: "duplicate", reason: "already in the library" });
      continue;
    }
    known.add(url);
    if (opts.dryRun) {
      report.imported++;
      push({ file: url, status: "would-import" });
      continue;
    }
    const { keep, skipped } = usableTags(row.tags);
    report.tags_skipped += skipped;
    try {
      const r = ingest(
        paths,
        { kind: "url", url, via: "import", capturedAt: row.capturedAt, note: row.note, title: row.title, source: row.context ? { context: row.context } : undefined },
        { now: opts.now },
      );
      if (r.duplicate) {
        report.duplicates++;
        push({ file: url, status: "duplicate", uid: r.uid, id: r.id });
        continue;
      }
      if (keep.length) updateFrameFile(r.path, (doc) => applyTagOps(doc.fm, keep.map((tag) => ({ op: "add" as const, tag }))));
      report.imported++;
      report.imported_uids.push(r.uid);
      report.imported_paths.push(r.path);
      push({ file: url, status: "imported", uid: r.uid, id: r.id });
    } catch (e) {
      report.errors++;
      push({ file: url, status: "error", reason: (e as Error).message });
    }
  }
  return report;
}
