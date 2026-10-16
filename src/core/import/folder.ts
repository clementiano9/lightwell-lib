import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { CliError, EXIT } from "../errors.ts";
import { applyTagOps } from "../edit.ts";
import { updateFrameFile } from "../frame.ts";
import { ingest, type IngestResult } from "../ingest.ts";
import type { Paths } from "../paths.ts";

export interface NoteEntry {
  note?: string;
  tags?: string[];
  context?: string;
  for?: string;
  title?: string;
}
export type NoteMap = Record<string, NoteEntry | string>;

export interface ImportItem {
  file: string;
  status: "imported" | "duplicate" | "skipped" | "error" | "would-import";
  uid?: string;
  id?: string;
  reason?: string;
}

export interface ImportReport {
  imported: number;
  duplicates: number;
  skipped: number;
  errors: number;
  items: ImportItem[];
}

export function loadNoteMap(file: string): NoteMap {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new CliError(EXIT.usage, `cannot read note map ${file}: ${(e as Error).message}`);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new CliError(EXIT.usage, "a note map is a JSON object of file name to note");
  return raw as NoteMap;
}

function entryFor(map: NoteMap | undefined, root: string, file: string): NoteEntry | null {
  if (!map) return null;
  const e = map[relative(root, file)] ?? map[basename(file)];
  if (e === undefined) return null;
  return typeof e === "string" ? { note: e } : e;
}

// Hidden files and folders are skipped; nothing in the source folder is ever modified or moved.
function collect(root: string): { files: string[]; skipped: string[] } {
  const files: string[] = [];
  const skipped: string[] = [];
  const visit = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = join(dir, e.name);
      if (e.name.startsWith(".")) skipped.push(full);
      else if (e.isDirectory()) visit(full);
      else if (e.isFile()) files.push(full);
      else skipped.push(full);
    }
  };
  visit(root);
  return { files, skipped };
}

export function importFolder(
  paths: Paths,
  source: string,
  opts: { noteMap?: NoteMap; dryRun?: boolean; now?: Date } = {},
): ImportReport {
  if (!existsSync(source)) throw new CliError(EXIT.notFound, `no such file or folder: ${source}`);
  const st = statSync(source);
  const { files, skipped } = st.isDirectory() ? collect(source) : { files: [source], skipped: [] as string[] };
  const root = st.isDirectory() ? source : join(source, "..");
  const report: ImportReport = { imported: 0, duplicates: 0, skipped: skipped.length, errors: 0, items: [] };
  for (const s of skipped) report.items.push({ file: s, status: "skipped", reason: "hidden or not a regular file" });

  for (const file of files) {
    if (opts.dryRun) {
      report.imported++;
      report.items.push({ file, status: "would-import" });
      continue;
    }
    const extra = entryFor(opts.noteMap, root, file);
    try {
      const r: IngestResult = ingest(
        paths,
        {
          kind: "file",
          path: file,
          via: "import",
          capturedAt: new Date(statSync(file).mtimeMs),
          note: extra?.note,
          for: extra?.for,
          title: extra?.title,
          source: extra?.context ? { context: extra.context } : undefined,
        },
        { now: opts.now },
      );
      if (r.duplicate) {
        report.duplicates++;
        report.items.push({ file, status: "duplicate", uid: r.uid, id: r.id });
        continue;
      }
      if (extra?.tags?.length) {
        updateFrameFile(r.path, (doc) => applyTagOps(doc.fm, extra.tags!.map((tag) => ({ op: "add" as const, tag }))));
      }
      report.imported++;
      report.items.push({ file, status: "imported", uid: r.uid, id: r.id });
    } catch (e) {
      report.errors++;
      report.items.push({ file, status: "error", reason: (e as Error).message });
    }
  }
  return report;
}
