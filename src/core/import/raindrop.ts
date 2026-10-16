import { NotThisFormat, type BookmarkRow } from "./bookmarks.ts";
import { parseWhen, readCsvTable } from "./csv.ts";

// Raindrop's export has id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite; its import page lists the
// columns url (required), folder, title, note, tags, created. Columns are read by name so either order and any subset works.
// Tags are comma separated, a folder is a path like Inspiration/Apps, created is ISO 8601 or a Unix timestamp.
export function parseRaindropCsv(text: string): BookmarkRow[] {
  const { header, records } = readCsvTable(text);
  if (!header.includes("url")) throw new NotThisFormat("this is not a Raindrop CSV export: there is no url column");
  return records.map((r, i) => ({
    url: r.url ?? "",
    title: r.title || undefined,
    note: r.note || undefined,
    tags: (r.tags ?? "")
      .split(",")
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean),
    capturedAt: parseWhen(r.created),
    context: r.folder ? `Raindrop: ${r.folder}`.slice(0, 300) : undefined,
    line: i + 2,
  }));
}
