import { existsSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";
import { isoLocal } from "../core/ids.ts";
import type { Paths } from "../core/paths.ts";
import { MD_MARKERS, blockInstallEdit, blockUninstallEdit, renderClaudeBlock } from "./agents-md.ts";
import { backupFiles } from "./backup.ts";
import { dropInstall, readManifest, recordKey, saveInstall, type FileRecord, type InstallRecord, type Report } from "./manifest.ts";
import { jsonText, readJson, removeHooks, unifiedDiff, upsertHook, writeKeepingMode, type Json, type JsonFile } from "./merge-json.ts";
import { SKILL_TEXT, isLightwellSkill, removeSkill, skillFile, writeSkill } from "./skill.ts";

export const TARGET = "claude";
export const HOOKS = [{ event: "SessionStart", sub: "claude-session", timeout: 5, matcher: "startup|resume|clear|compact" }] as const;
// Written only with --every-prompt: it speaks up unasked, so the owner chooses it.
export const PROMPT_HOOK = { event: "UserPromptSubmit", sub: "claude-prompt", timeout: 5 } as const;
export const MCP_NAME = "lightwell";

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export interface ClaudeTargets {
  home: string;
  claudeDir: string;
  settings: string;
  skillsDir: string;
  claudeJson: string;
  // ~/.claude/CLAUDE.md: the owner's own instructions, which carry the managed Lightwell block.
  claudeMd: string;
}

// ~/.claude/settings.json, ~/.claude/skills/ and ~/.claude.json; CLAUDE_CONFIG_DIR moves all three the way Claude Code does.
export function claudeTargets(home: string, env: Record<string, string | undefined> = process.env, explicitHome = false): ClaudeTargets {
  const dir = !explicitHome && env.CLAUDE_CONFIG_DIR ? env.CLAUDE_CONFIG_DIR : join(home, ".claude");
  return { home, claudeDir: dir, settings: join(dir, "settings.json"), skillsDir: join(dir, "skills"), claudeMd: join(dir, "CLAUDE.md"), claudeJson: !explicitHome && env.CLAUDE_CONFIG_DIR ? join(dir, ".claude.json") : join(home, ".claude.json") };
}

export interface InstallOptions {
  paths: Paths;
  targets: ClaudeTargets;
  bin: string;
  mcpMode: "cli" | "direct";
  dryRun: boolean;
  everyPrompt?: boolean;
  claudeBin?: string | null;
  now?: Date;
}

// Folders the install had to create go away with their files, but only while they are empty.
function pruneEmptyDirs(from: string, stopAt: string): void {
  for (let d = from; d !== stopAt && d.startsWith(stopAt) && d.length > stopAt.length; d = dirname(d)) {
    try {
      rmdirSync(d);
    } catch {
      return;
    }
  }
}

const shellQuote = (s: string): string => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

function runClaude(claudeBin: string, args: string[], home: string): { ok: boolean; out: string } {
  const r = Bun.spawnSync([claudeBin, ...args], { env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe", timeout: 60_000 });
  return { ok: r.exitCode === 0, out: `${r.stdout.toString()}${r.stderr.toString()}`.trim() };
}

const union = (a: readonly string[], b: readonly string[]): string[] => [...new Set([...a, ...b])];

export function installClaude(o: InstallOptions): Report {
  const t = o.targets;
  const key = recordKey(TARGET, t.home);
  const prev = readManifest(o.paths).installs[key];
  const report: Report = { target: TARGET, action: "install", dry_run: o.dryRun, home: t.home, bin: o.bin, mcp_mode: o.mcpMode, changes: [], backup_dir: null, notes: [], diff: "" };

  // 1. hooks in settings.json
  const settings = readJson(t.settings);
  const nextSettings: JsonFile = { ...settings, value: structuredClone(settings.value) };
  let createdInSettings: string[] = [];
  for (const h of o.everyPrompt ? [PROMPT_HOOK, ...HOOKS] : HOOKS) {
    const note = upsertHook(nextSettings.value, { event: h.event, command: `${shellQuote(o.bin)} hook ${h.sub}`, timeout: h.timeout, ...("matcher" in h ? { matcher: h.matcher } : {}) });
    createdInSettings = union(createdInSettings, note.created);
  }
  if (!o.everyPrompt) {
    const created = prev?.files.find((f) => f.path === t.settings)?.created;
    if (removeHooks(nextSettings.value, { created, marker: ` hook ${PROMPT_HOOK.sub}` }) > 0) report.notes.push("removed the per-prompt hook; taste install claude --every-prompt keeps it");
  }
  const settingsAfter = jsonText(nextSettings);
  const settingsChanged = settings.raw === null || JSON.stringify(settings.value) !== JSON.stringify(nextSettings.value);

  // 2. the skill
  const skillPath = skillFile(t.skillsDir);
  const skillBefore = existsSync(skillPath) ? readFileSync(skillPath, "utf8") : null;
  const skillChanged = skillBefore !== SKILL_TEXT;

  // 3. the managed block in CLAUDE.md, written the way the Codex and Gemini installers write theirs
  const md = blockInstallEdit(t.claudeMd, renderClaudeBlock(o.paths.library), MD_MARKERS, "Lightwell block");
  const mdChanged = md.before !== md.after;

  // 4. the MCP server
  let mcpMode = o.mcpMode;
  let claudeBin: string | null = null;
  if (mcpMode === "cli") {
    claudeBin = o.claudeBin === undefined ? (Bun.which("claude") ?? null) : o.claudeBin;
    if (!claudeBin) {
      mcpMode = "direct";
      report.notes.push("`claude` is not on PATH, so the MCP server was written to .claude.json directly");
    }
  }
  report.mcp_mode = mcpMode;
  const cj = readJson(t.claudeJson);
  const nextCj: JsonFile = { ...cj, value: structuredClone(cj.value) };
  let createdInCj: string[] = [];
  const mcpEntry = { type: "stdio", command: o.bin, args: ["mcp"] };
  if (mcpMode === "direct") {
    if (nextCj.value.mcpServers !== undefined && (typeof nextCj.value.mcpServers !== "object" || nextCj.value.mcpServers === null || Array.isArray(nextCj.value.mcpServers))) {
      throw new CliError(EXIT.invalid, `\`mcpServers\` in ${t.claudeJson} is not an object; it was not touched`);
    }
    if (nextCj.value.mcpServers === undefined) {
      nextCj.value.mcpServers = {};
      createdInCj = ["mcpServers"];
    }
    nextCj.value.mcpServers[MCP_NAME] = mcpEntry;
  }
  const cjChanged = mcpMode === "direct" && (cj.raw === null || JSON.stringify(cj.value) !== JSON.stringify(nextCj.value));
  const mcpCommand = [claudeBin ?? "claude", "mcp", "add", "--scope", "user", MCP_NAME, "--", o.bin, "mcp"];
  // Through `claude mcp add` the entry lands in .claude.json as the same server; when it is already registered for this binary,
  // running the command again would only back the whole file up for nothing.
  const registered = isObj(cj.value.mcpServers) ? cj.value.mcpServers[MCP_NAME] : undefined;
  const mcpCurrent = isObj(registered) && registered.command === o.bin && JSON.stringify(registered.args) === JSON.stringify(["mcp"]) && (registered.type === undefined || registered.type === "stdio");
  const mcpCommandNeeded = mcpMode === "cli" && !mcpCurrent;

  // report and diff
  const diffs: string[] = [];
  if (settingsChanged) {
    report.changes.push({ file: t.settings, action: settings.exists ? "update" : "create", detail: o.everyPrompt ? "hooks UserPromptSubmit and SessionStart" : "hook SessionStart" });
    diffs.push(unifiedDiff(settings.raw, settingsAfter, t.settings, t.settings));
  } else report.changes.push({ file: t.settings, action: "unchanged" });
  if (skillChanged) {
    report.changes.push({ file: skillPath, action: skillBefore === null ? "create" : "update", detail: "skill lightwell" });
    diffs.push(unifiedDiff(skillBefore, SKILL_TEXT, skillPath, skillPath));
  } else report.changes.push({ file: skillPath, action: "unchanged" });
  if (mdChanged) {
    report.changes.push({ file: t.claudeMd, action: md.before === null ? "create" : "update", detail: "Lightwell block" });
    diffs.push(unifiedDiff(md.before, md.after ?? "", t.claudeMd, t.claudeMd));
  } else report.changes.push({ file: t.claudeMd, action: "unchanged" });
  if (mcpMode === "direct") {
    if (cjChanged) {
      report.changes.push({ file: t.claudeJson, action: cj.exists ? "update" : "create", detail: `mcpServers.${MCP_NAME}` });
      diffs.push(unifiedDiff(cj.raw, jsonText(nextCj), t.claudeJson, t.claudeJson));
    } else report.changes.push({ file: t.claudeJson, action: "unchanged" });
  } else if (mcpCommandNeeded) {
    report.changes.push({ file: t.claudeJson, action: "command", detail: mcpCommand.map(shellQuote).join(" ") });
  } else {
    report.changes.push({ file: t.claudeJson, action: "unchanged" });
  }
  report.diff = diffs.join("");
  if (o.dryRun) return report;

  // write, after copying every file we are about to touch
  const touched: string[] = [];
  if (settingsChanged) touched.push(t.settings);
  if (skillChanged) touched.push(skillPath);
  if (mdChanged && md.before !== null) touched.push(t.claudeMd);
  if (mcpMode === "direct" ? cjChanged : mcpCommandNeeded) touched.push(t.claudeJson);
  const nothingToDo = !settingsChanged && !skillChanged && !mdChanged && (mcpMode === "direct" ? !cjChanged : !mcpCommandNeeded);
  const backup = nothingToDo ? { dir: null as string | null, entries: [] } : backupFiles(o.paths, touched, o.now);
  report.backup_dir = backup.dir;
  const backupOf = (file: string): string | null => backup.entries.find((e) => e.original === file)?.backup ?? null;

  if (settingsChanged) writeKeepingMode(t.settings, settingsAfter);
  if (skillChanged) writeSkill(t.skillsDir);
  if (mdChanged) writeKeepingMode(t.claudeMd, md.after!);
  if (mcpMode === "direct" && cjChanged) writeKeepingMode(t.claudeJson, jsonText(nextCj));
  if (mcpCommandNeeded) {
    runClaude(claudeBin!, ["mcp", "remove", "--scope", "user", MCP_NAME], t.home);
    const r = runClaude(claudeBin!, mcpCommand.slice(1), t.home);
    if (!r.ok) throw new CliError(EXIT.error, `claude mcp add failed: ${r.out.split("\n")[0] ?? "no output"}; hooks and skill were installed`);
  }

  // the manifest keeps what the first install created, so a re-run does not forget it
  const prevFile = (file: string): FileRecord | undefined => prev?.files.find((f) => f.path === file);
  const rec = (file: string, existedBefore: boolean, created: string[]): FileRecord => {
    const p = prevFile(file);
    return { path: file, created_file: p ? p.created_file : !existedBefore, created: union(p?.created ?? [], created), backup: p?.backup ?? backupOf(file) };
  };
  const files: FileRecord[] = [rec(t.settings, settings.exists, createdInSettings), rec(skillPath, skillBefore !== null, [])];
  const mdPrev = prevFile(t.claudeMd);
  const mdAdded = md.added ?? mdPrev?.added;
  files.push({ ...rec(t.claudeMd, md.before !== null, []), ...(mdAdded !== undefined ? { added: mdAdded } : {}) });
  files.push(mcpMode === "direct" ? rec(t.claudeJson, cj.exists, createdInCj) : { path: t.claudeJson, created_file: false, created: [], backup: prevFile(t.claudeJson)?.backup ?? backupOf(t.claudeJson) });
  const record: InstallRecord = { home: t.home, bin: o.bin, installed_at: isoLocal(o.now ?? new Date()), mcp_mode: mcpMode, files };
  saveInstall(o.paths, key, record);
  return report;
}

export function uninstallClaude(o: Omit<InstallOptions, "mcpMode">): Report {
  const t = o.targets;
  const key = recordKey(TARGET, t.home);
  const prev: InstallRecord | undefined = readManifest(o.paths).installs[key];
  const prevFile = (file: string): FileRecord | undefined => prev?.files.find((f) => f.path === file);
  const report: Report = { target: TARGET, action: "uninstall", dry_run: o.dryRun, home: t.home, bin: o.bin, mcp_mode: prev?.mcp_mode ?? null, changes: [], backup_dir: null, notes: [], diff: "" };
  const diffs: string[] = [];

  // settings.json: take our hook entries out; delete the file only if the install created it and nothing else is in it
  const settings = readJson(t.settings);
  const nextSettings: JsonFile = { ...settings, value: structuredClone(settings.value) };
  const sRec = prevFile(t.settings);
  const removedHooks = settings.exists ? removeHooks(nextSettings.value, { created: sRec?.created }) : 0;
  const settingsGone = removedHooks > 0 && sRec?.created_file === true && Object.keys(nextSettings.value).length === 0;
  if (removedHooks > 0) {
    report.changes.push({ file: t.settings, action: settingsGone ? "delete" : "update", detail: `${removedHooks} hook entr${removedHooks === 1 ? "y" : "ies"}` });
    diffs.push(unifiedDiff(settings.raw, settingsGone ? "" : jsonText(nextSettings), t.settings, t.settings));
  } else report.changes.push({ file: t.settings, action: "unchanged" });

  // the skill
  const skillPath = skillFile(t.skillsDir);
  const skillBefore = existsSync(skillPath) ? readFileSync(skillPath, "utf8") : null;
  const skillOurs = skillBefore !== null && isLightwellSkill(skillBefore);
  const kRec = prevFile(skillPath);
  const restore = skillOurs && kRec && !kRec.created_file && kRec.backup && existsSync(kRec.backup) ? readFileSync(kRec.backup, "utf8") : null;
  if (skillOurs) {
    report.changes.push({ file: skillPath, action: restore !== null && restore !== skillBefore ? "update" : "delete", detail: restore !== null && restore !== skillBefore ? "restored the file that was there before" : "skill lightwell" });
    diffs.push(unifiedDiff(skillBefore, restore !== null ? restore : "", skillPath, skillPath));
  } else report.changes.push({ file: skillPath, action: "unchanged" });

  // the managed block in CLAUDE.md; the owner's own text around it is not touched
  const md = blockUninstallEdit(t.claudeMd, MD_MARKERS, prevFile(t.claudeMd), "Lightwell block");
  const mdChanged = md.before !== md.after;
  if (mdChanged) {
    report.changes.push({ file: t.claudeMd, action: md.after === null ? "delete" : "update", detail: "Lightwell block" });
    diffs.push(unifiedDiff(md.before, md.after ?? "", t.claudeMd, t.claudeMd));
  } else report.changes.push({ file: t.claudeMd, action: "unchanged" });

  // the MCP server
  const cj = readJson(t.claudeJson);
  const nextCj: JsonFile = { ...cj, value: structuredClone(cj.value) };
  const hasMcp = isObj(cj.value.mcpServers) && MCP_NAME in cj.value.mcpServers;
  const mode = prev?.mcp_mode ?? null;
  const claudeBin = o.claudeBin === undefined ? (Bun.which("claude") ?? null) : o.claudeBin;
  const viaCli = hasMcp && mode === "cli" && !!claudeBin;
  const cRec = prevFile(t.claudeJson);
  if (hasMcp) {
    delete nextCj.value.mcpServers[MCP_NAME];
    if (Object.keys(nextCj.value.mcpServers).length === 0 && (cRec ? cRec.created.includes("mcpServers") : true)) delete nextCj.value.mcpServers;
  }
  const cjGone = hasMcp && !viaCli && cRec?.created_file === true && Object.keys(nextCj.value).length === 0;
  if (hasMcp && viaCli) report.changes.push({ file: t.claudeJson, action: "command", detail: `claude mcp remove --scope user ${MCP_NAME}` });
  else if (hasMcp) {
    report.changes.push({ file: t.claudeJson, action: cjGone ? "delete" : "update", detail: `mcpServers.${MCP_NAME}` });
    diffs.push(unifiedDiff(cj.raw, cjGone ? "" : jsonText(nextCj), t.claudeJson, t.claudeJson));
  } else report.changes.push({ file: t.claudeJson, action: "unchanged" });

  report.diff = diffs.join("");
  if (o.dryRun) return report;

  const touched: string[] = [];
  if (removedHooks > 0) touched.push(t.settings);
  if (skillOurs) touched.push(skillPath);
  if (mdChanged) touched.push(t.claudeMd);
  if (hasMcp) touched.push(t.claudeJson);
  if (touched.length) report.backup_dir = backupFiles(o.paths, touched, o.now).dir;

  if (removedHooks > 0) {
    if (settingsGone) {
      unlinkSync(t.settings);
      pruneEmptyDirs(dirname(t.settings), t.home);
    } else writeKeepingMode(t.settings, jsonText(nextSettings));
  }
  if (skillOurs) {
    if (restore !== null) writeKeepingMode(skillPath, restore);
    else {
      removeSkill(t.skillsDir);
      if (kRec?.created_file) pruneEmptyDirs(t.skillsDir, t.home);
    }
  }
  if (mdChanged) {
    if (md.after === null) {
      unlinkSync(t.claudeMd);
      pruneEmptyDirs(dirname(t.claudeMd), t.home);
    } else writeKeepingMode(t.claudeMd, md.after);
  }
  if (hasMcp) {
    if (viaCli) {
      const r = runClaude(claudeBin!, ["mcp", "remove", "--scope", "user", MCP_NAME], t.home);
      if (!r.ok) report.notes.push(`claude mcp remove failed (${r.out.split("\n")[0] ?? "no output"}); editing .claude.json directly`);
      const after = readJson(t.claudeJson);
      if (isObj(after.value.mcpServers) && MCP_NAME in after.value.mcpServers) {
        delete after.value.mcpServers[MCP_NAME];
        if (Object.keys(after.value.mcpServers).length === 0 && (cRec ? cRec.created.includes("mcpServers") : true)) delete after.value.mcpServers;
        writeKeepingMode(t.claudeJson, jsonText(after));
      }
    } else if (cjGone) unlinkSync(t.claudeJson);
    else writeKeepingMode(t.claudeJson, jsonText(nextCj));
  }
  dropInstall(o.paths, key);
  return report;
}
