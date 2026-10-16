import { join } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";
import type { Paths } from "../core/paths.ts";
import { isObj, jsonInstallEdit, jsonUninstallEdit, removeMcpServer, runInstall, runUninstall, shellQuote, upsertMcpServer, type Edit, type RunOptions } from "./harness-common.ts";
import { readManifest, recordKey, type FileRecord, type Report } from "./manifest.ts";
import type { Json } from "./merge-json.ts";

export const TARGET = "cursor";
export const MARKER = " hook cursor-";
export const MCP_NAME = "lightwell";
const EVENT = "sessionStart";

export interface CursorTargets {
  home: string;
  cursorDir: string;
  hooks: string;
  mcp: string;
}

export function cursorTargets(home: string): CursorTargets {
  const dir = join(home, ".cursor");
  return { home, cursorDir: dir, hooks: join(dir, "hooks.json"), mcp: join(dir, "mcp.json") };
}

export interface CursorOptions {
  paths: Paths;
  targets: CursorTargets;
  bin: string;
  dryRun: boolean;
  now?: Date;
}

const runOptions = (o: CursorOptions): RunOptions => ({ paths: o.paths, target: TARGET, home: o.targets.home, bin: o.bin, dryRun: o.dryRun, now: o.now });

const isOurs = (h: unknown): boolean => isObj(h) && typeof h.command === "string" && h.command.includes(MARKER);

// ~/.cursor/hooks.json is `{"version":1,"hooks":{"<event>":[{"command":...}]}}` (https://cursor.com/docs/hooks): no groups.
// No `timeout` is written because the docs do not give its unit; the hook has its own 1.5 s guard.
export function upsertCursorHook(value: Json, command: string): string[] {
  const created: string[] = [];
  if (value.version === undefined) {
    value.version = 1;
    created.push("version");
  }
  if (value.hooks === undefined) {
    value.hooks = {};
    created.push("hooks");
  } else if (!isObj(value.hooks)) throw new CliError(EXIT.invalid, "`hooks` in the Cursor hooks file is not an object; it was not touched");
  if (value.hooks[EVENT] === undefined) {
    value.hooks[EVENT] = [];
    created.push(`hooks.${EVENT}`);
  } else if (!Array.isArray(value.hooks[EVENT])) throw new CliError(EXIT.invalid, `\`hooks.${EVENT}\` in the Cursor hooks file is not a list; it was not touched`);
  const list: unknown[] = value.hooks[EVENT];
  const first = list.findIndex(isOurs);
  if (first === -1) list.push({ command });
  else {
    list[first] = { ...(list[first] as Json), command };
    value.hooks[EVENT] = list.filter((h, i) => i === first || !isOurs(h));
  }
  return created;
}

export function removeCursorHooks(value: Json, created: string[] | undefined): number {
  if (!isObj(value.hooks)) return 0;
  let removed = 0;
  for (const event of Object.keys(value.hooks)) {
    const list = value.hooks[event];
    if (!Array.isArray(list)) continue;
    const kept = list.filter((h) => !isOurs(h));
    if (kept.length === list.length) continue;
    removed += list.length - kept.length;
    value.hooks[event] = kept;
    if (kept.length === 0 && (created ? created.includes(`hooks.${event}`) : true)) delete value.hooks[event];
  }
  if (removed === 0) return 0;
  if (Object.keys(value.hooks).length === 0 && (created ? created.includes("hooks") : true)) delete value.hooks;
  if (value.version === 1 && Object.keys(value).length === 1 && (created ? created.includes("version") : true)) delete value.version;
  return removed;
}

export function installCursor(o: CursorOptions): Report {
  const t = o.targets;
  const edits: Edit[] = [
    jsonInstallEdit(t.hooks, `hooks.${EVENT}`, (v) => upsertCursorHook(v, `${shellQuote(o.bin)} hook cursor-session`)),
    jsonInstallEdit(t.mcp, `mcpServers.${MCP_NAME}`, (v) => upsertMcpServer(v, MCP_NAME, { type: "stdio", command: o.bin, args: ["mcp"] }, t.mcp)),
  ];
  const notes = [
    "file shape follows the Cursor docs; Cursor is not run here, so this install is unverified",
    "Cursor has no per-prompt hook: it gets the session card, the MCP server and, with --project, the AGENTS.md block. Cursor's global rules live in its settings, not in a file",
  ];
  return runInstall(runOptions(o), edits, notes);
}

export function uninstallCursor(o: CursorOptions): Report {
  const t = o.targets;
  const rec = readManifest(o.paths).installs[recordKey(TARGET, t.home)];
  const recOf = (file: string): FileRecord | undefined => rec?.files.find((f) => f.path === file);
  const edits: Edit[] = [
    jsonUninstallEdit(t.hooks, "hook entry", recOf(t.hooks), (v, created) => removeCursorHooks(v, created)),
    jsonUninstallEdit(t.mcp, "mcp server", recOf(t.mcp), (v, created) => removeMcpServer(v, MCP_NAME, created)),
  ];
  return runUninstall(runOptions(o), edits);
}
