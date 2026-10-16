import { NotThisFormat, type BookmarkRow } from "./bookmarks.ts";
import { parseWhen, readCsvTable } from "./csv.ts";

// Pocket's export (mailed as zipped CSV files since 2025) has title,url,time_added,tags,status, newer files also a cursor
// column. time_added is Unix seconds, tags are separated by a pipe, status is unread or archive.
export function parsePocketCsv(text: string): BookmarkRow[] {
  const { header, records } = readCsvTable(text);
  if (!header.includes("url")) throw new NotThisFormat("this is not a Pocket CSV export: there is no url column");
  return records.map((r, i) => ({
    url: r.url ?? "",
    title: r.title || undefined,
    tags: (r.tags ?? "")
      .split("|")
      .map((t) => t.trim())
      .filter(Boolean),
    capturedAt: parseWhen(r.time_added),
    context: "Pocket",
    line: i + 2,
  }));
}
