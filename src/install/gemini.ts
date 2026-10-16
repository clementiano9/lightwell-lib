import { join } from "node:path";
import type { Paths } from "../core/paths.ts";
import { MD_MARKERS, blockInstallEdit, blockUninstallEdit, renderAgentsBlock } from "./agents-md.ts";
import { isObj, jsonInstallEdit, jsonUninstallEdit, removeMcpServer, runInstall, runUninstall, shellQuote, union, upsertMcpServer, type Edit, type RunOptions } from "./harness-common.ts";
import { readManifest, recordKey, type FileRecord, type Report } from "./manifest.ts";
import { readJson, removeHooks, upsertHook, type Json } from "./merge-json.ts";

export const TARGET = "gemini";
export const MARKER = " hook gemini-";
export const MCP_NAME = "lightwell";
// Gemini CLI measures hook timeouts in milliseconds (https://geminicli.com/docs/hooks/reference).
export const HOOK_TIMEOUT_MS = 5000;

export interface GeminiTargets {
  home: string;
  geminiDir: string;
  settings: string;
  geminiMd: string;
}

export function geminiTargets(home: string): GeminiTargets {
  const dir = join(home, ".gemini");
  return { home, geminiDir: dir, settings: join(dir, "settings.json"), geminiMd: join(dir, "GEMINI.md") };
}

export interface GeminiOptions {
  paths: Paths;
  targets: GeminiTargets;
  bin: string;
  dryRun: boolean;
  now?: Date;
}

const runOptions = (o: GeminiOptions): RunOptions => ({ paths: o.paths, target: TARGET, home: o.targets.home, bin: o.bin, dryRun: o.dryRun, now: o.now });

// Settings that would stop Gemini CLI from using what the install writes.
export function geminiWarnings(settings: Json, geminiMd: string): string[] {
  const out: string[] = [];
  if (isObj(settings.hooksConfig) && settings.hooksConfig.enabled === false) out.push("hooksConfig.enabled is false in settings.json, so Gemini CLI will not run the Lightwell hook");
  const names = isObj(settings.context) ? settings.context.fileName : undefined;
  const list = typeof names === "string" ? [names] : Array.isArray(names) ? names : null;
  if (list && !list.includes("GEMINI.md")) out.push(`context.fileName in settings.json does not list GEMINI.md, so Gemini CLI will not read the block in ${geminiMd}`);
  return out;
}

export function installGemini(o: GeminiOptions): Report {
  const t = o.targets;
  const edits: Edit[] = [
    jsonInstallEdit(t.settings, `hooks.BeforeAgent and mcpServers.${MCP_NAME}`, (v) => {
      const hook = upsertHook(v, { event: "BeforeAgent", command: `${shellQuote(o.bin)} hook gemini-before-agent`, timeout: HOOK_TIMEOUT_MS }, MARKER);
      return union(hook.created, upsertMcpServer(v, MCP_NAME, { command: o.bin, args: ["mcp"] }, t.settings));
    }),
    blockInstallEdit(t.geminiMd, renderAgentsBlock(o.paths.library), MD_MARKERS, "Lightwell block"),
  ];
  const notes = ["file shape follows the Gemini CLI docs; Gemini CLI is not run here, so this install is unverified", ...geminiWarnings(readJson(t.settings).value, t.geminiMd)];
  return runInstall(runOptions(o), edits, notes);
}

export function uninstallGemini(o: GeminiOptions): Report {
  const t = o.targets;
  const rec = readManifest(o.paths).installs[recordKey(TARGET, t.home)];
  const recOf = (file: string): FileRecord | undefined => rec?.files.find((f) => f.path === file);
  const edits: Edit[] = [
    jsonUninstallEdit(t.settings, "hook entry and mcp server", recOf(t.settings), (v, created) => removeHooks(v, { created, marker: MARKER }) + removeMcpServer(v, MCP_NAME, created)),
    blockUninstallEdit(t.geminiMd, MD_MARKERS, recOf(t.geminiMd), "Lightwell block"),
  ];
  return runUninstall(runOptions(o), edits);
}
