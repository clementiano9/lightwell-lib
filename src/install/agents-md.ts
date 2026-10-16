import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import blockTemplate from "../../templates/agents-block.md" with { type: "text" };
import claudeBlockTemplate from "../../templates/claude-block.md" with { type: "text" };
import { CliError, EXIT } from "../core/errors.ts";
import type { Paths } from "../core/paths.ts";
import { runInstall, runUninstall, type Edit, type RunOptions } from "./harness-common.ts";
import { dropInstall, readManifest, recordKey, type FileRecord, type Report } from "./manifest.ts";

export const TARGET = "agents-md";

// A managed block is the lines from the start marker to the end marker. Markdown files use HTML comments, TOML uses `#` comments.
export interface Markers {
  start: RegExp;
  end: RegExp;
}
export const MD_MARKERS: Markers = { start: /^<!-- lightwell:start\b.*$/, end: /^<!-- lightwell:end -->\s*$/ };
export const TOML_MARKERS: Markers = { start: /^# lightwell:start\b.*$/, end: /^# lightwell:end\s*$/ };

// PRD 5.18 with {lib} replaced by the absolute library path.
export function renderAgentsBlock(lib: string): string {
  const text = blockTemplate.endsWith("\n") ? blockTemplate : blockTemplate + "\n";
  return text.split("{lib}").join(lib);
}

// The shorter block `taste install claude` puts into ~/.claude/CLAUDE.md: it names the stamp and the pull path, since Claude Code
// already gets hooks, a skill and the MCP server.
export function renderClaudeBlock(lib: string): string {
  const text = claudeBlockTemplate.endsWith("\n") ? claudeBlockTemplate : claudeBlockTemplate + "\n";
  return text.split("{lib}").join(lib);
}

interface Span {
  start: number;
  end: number;
}

// Each span runs from the first character of the start line to just after the newline of the end line.
function findSpans(text: string, m: Markers, where: string): Span[] {
  const spans: Span[] = [];
  let open: number | null = null;
  for (let pos = 0; pos < text.length; ) {
    const nl = text.indexOf("\n", pos);
    const next = nl === -1 ? text.length : nl + 1;
    const line = text.slice(pos, nl === -1 ? text.length : nl).replace(/\r$/, "");
    if (open === null) {
      if (m.start.test(line)) open = pos;
    } else if (m.end.test(line)) {
      spans.push({ start: open, end: next });
      open = null;
    }
    pos = next;
  }
  if (open !== null) throw new CliError(EXIT.invalid, `${where} has a lightwell:start marker without a lightwell:end marker; it was not touched`);
  return spans;
}

// Puts `block` into `text`: replaces the managed block in place (dropping duplicates) or appends it after a blank line.
// `added` is the separating text that was inserted, so an uninstall can take out exactly that.
export function applyBlock(text: string | null, block: string, m: Markers, where = "the file"): { text: string; added: string | undefined } {
  if (text === null || text === "") return { text: block, added: text === null ? undefined : "" };
  const spans = findSpans(text, m, where);
  if (spans.length === 0) {
    const sep = text.endsWith("\n\n") || text.endsWith("\r\n\r\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
    return { text: text + sep + block, added: sep };
  }
  let out = text;
  for (const s of spans.slice(1).reverse()) out = out.slice(0, s.start) + out.slice(s.end);
  const first = spans[0]!;
  return { text: out.slice(0, first.start) + block + out.slice(first.end), added: undefined };
}

// The text without its managed block(s), or null when there is none. With the manifest's `added` the result is the original file.
export function stripBlock(text: string, m: Markers, added: string | undefined, where = "the file"): string | null {
  const spans = findSpans(text, m, where);
  if (spans.length === 0) return null;
  const first = spans[0]!;
  let out = text;
  for (const s of [...spans].reverse()) out = out.slice(0, s.start) + out.slice(s.end);
  let head = out.slice(0, first.start);
  const tail = out.slice(first.start);
  if (added !== undefined) {
    if (added !== "" && head.endsWith(added)) head = head.slice(0, -added.length);
  } else if (head.endsWith("\n\n")) head = head.slice(0, -1);
  return head + tail;
}

export function blockInstallEdit(file: string, block: string, m: Markers, detail: string): Edit {
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const r = applyBlock(before, block, m, file);
  return { file, before, after: r.text, detail, ...(r.added !== undefined ? { added: r.added } : {}) };
}

export function blockUninstallEdit(file: string, m: Markers, rec: FileRecord | undefined, detail: string): Edit {
  if (!existsSync(file)) return { file, before: null, after: null };
  const before = readFileSync(file, "utf8");
  const stripped = stripBlock(before, m, rec?.added, file);
  if (stripped === null) return { file, before, after: before };
  if (stripped === "" && (rec ? rec.created_file : true)) return { file, before, after: null, detail };
  return { file, before, after: stripped, detail };
}

// ---- CLAUDE.md import --------------------------------------------------------------------------------------------

const IMPORT_LINE = "@AGENTS.md";
const IMPORT_RE = /^@(\.\/)?AGENTS\.md[ \t]*\r?$/m;

export function importInstallEdit(file: string): Edit {
  const before = readFileSync(file, "utf8");
  if (IMPORT_RE.test(before)) return { file, before, after: before };
  const added = `${before === "" || before.endsWith("\n") ? "" : "\n"}${IMPORT_LINE}\n`;
  return { file, before, after: before + added, detail: `imports ${IMPORT_LINE}`, added };
}

// Only a line this install appended is taken out again, so it needs the manifest; without it a hand-written import stays.
export function importUninstallEdit(file: string, rec: FileRecord | undefined): Edit {
  if (!existsSync(file)) return { file, before: null, after: null };
  const before = readFileSync(file, "utf8");
  if (!rec || rec.added === undefined) return { file, before, after: before };
  if (before.endsWith(rec.added)) return { file, before, after: before.slice(0, -rec.added.length), detail: `removed ${IMPORT_LINE}` };
  const lines = before.split("\n");
  const at = lines.findIndex((l) => l.replace(/\r$/, "") === IMPORT_LINE);
  if (at === -1) return { file, before, after: before };
  lines.splice(at, 1);
  return { file, before, after: lines.join("\n"), detail: `removed ${IMPORT_LINE}` };
}

// ---- taste install agents-md --project <dir> -----------------------------------------------------------------------

export interface AgentsMdOptions {
  paths: Paths;
  // The harness home that is in effect; recorded so `uninstall all` can find this project again.
  harnessHome: string;
  project: string;
  bin: string;
  dryRun: boolean;
  now?: Date;
}

export function projectDir(dir: string): string {
  const abs = resolve(dir);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new CliError(EXIT.notFound, `--project ${dir} is not a folder`);
  return abs;
}

const sameFile = (a: string, b: string): boolean => {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return false;
  }
};

function runOptions(o: AgentsMdOptions, project: string): RunOptions {
  return { paths: o.paths, target: TARGET, home: project, bin: o.bin, dryRun: o.dryRun, now: o.now, via: o.harnessHome };
}

export function installAgentsMd(o: AgentsMdOptions): Report {
  const project = projectDir(o.project);
  const agents = join(project, "AGENTS.md");
  const claude = join(project, "CLAUDE.md");
  const edits: Edit[] = [blockInstallEdit(agents, renderAgentsBlock(o.paths.library), MD_MARKERS, "Lightwell block")];
  const notes: string[] = [];
  if (existsSync(claude)) {
    if (existsSync(agents) && sameFile(agents, claude)) notes.push("CLAUDE.md and AGENTS.md are the same file, so no @AGENTS.md import was added");
    else edits.push(importInstallEdit(claude));
  } else notes.push("no CLAUDE.md here: Claude Code reads AGENTS.md on its own");
  return runInstall(runOptions(o, project), edits, notes);
}

export function uninstallAgentsMd(o: AgentsMdOptions): Report {
  const gone = resolve(o.project);
  if (!existsSync(gone) && readManifest(o.paths).installs[recordKey(TARGET, gone)]) {
    if (!o.dryRun) dropInstall(o.paths, recordKey(TARGET, gone));
    return { target: TARGET, action: "uninstall", dry_run: o.dryRun, home: gone, bin: o.bin, mcp_mode: null, changes: [], backup_dir: null, notes: [`${gone} no longer exists; its record was dropped`], diff: "" };
  }
  const project = projectDir(o.project);
  const rec = readManifest(o.paths).installs[recordKey(TARGET, project)];
  const recOf = (file: string) => rec?.files.find((f) => f.path === file);
  const agents = join(project, "AGENTS.md");
  const claude = join(project, "CLAUDE.md");
  const edits: Edit[] = [blockUninstallEdit(agents, MD_MARKERS, recOf(agents), "Lightwell block")];
  if (existsSync(claude)) edits.push(importUninstallEdit(claude, recOf(claude)));
  return runUninstall(runOptions(o, project), edits);
}

// Projects an earlier `install agents-md` recorded for this harness home, for `uninstall all`.
export function recordedProjects(paths: Paths, harnessHome: string): string[] {
  return Object.entries(readManifest(paths).installs)
    .filter(([key, rec]) => key.startsWith(`${TARGET}:`) && rec.via === harnessHome)
    .map(([, rec]) => rec.home);
}
