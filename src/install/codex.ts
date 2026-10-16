import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";
import type { Paths } from "../core/paths.ts";
import { MD_MARKERS, TOML_MARKERS, applyBlock, blockInstallEdit, blockUninstallEdit, renderAgentsBlock, stripBlock } from "./agents-md.ts";
import { jsonInstallEdit, jsonUninstallEdit, runInstall, runUninstall, shellQuote, union, type Edit, type RunOptions } from "./harness-common.ts";
import { readManifest, recordKey, type FileRecord, type Report } from "./manifest.ts";
import { removeHooks, upsertHook } from "./merge-json.ts";
import { SKILL_TEXT, isLightwellSkill, skillFile } from "./skill.ts";

export const TARGET = "codex";
export const MARKER = " hook codex-";
export const HOOKS = [
  { event: "UserPromptSubmit", sub: "codex-prompt", timeout: 5 },
  { event: "SessionStart", sub: "codex-session", timeout: 5, matcher: "startup|resume|clear|compact" },
] as const;
export const MCP_NAME = "lightwell";

export interface CodexTargets {
  home: string;
  codexDir: string;
  hooks: string;
  config: string;
  agentsMd: string;
  agentsOverride: string;
  // Codex reads user skills from $HOME/.agents/skills (https://developers.openai.com/codex/skills).
  skillsDir: string;
}

// ~/.codex, or $CODEX_HOME the way Codex itself does; an explicit --home wins.
export function codexTargets(home: string, env: Record<string, string | undefined> = process.env, explicitHome = false): CodexTargets {
  const dir = !explicitHome && env.CODEX_HOME ? env.CODEX_HOME : join(home, ".codex");
  return {
    home,
    codexDir: dir,
    hooks: join(dir, "hooks.json"),
    config: join(dir, "config.toml"),
    agentsMd: join(dir, "AGENTS.md"),
    agentsOverride: join(dir, "AGENTS.override.md"),
    skillsDir: join(home, ".agents", "skills"),
  };
}

export interface CodexOptions {
  paths: Paths;
  targets: CodexTargets;
  bin: string;
  dryRun: boolean;
  now?: Date;
}

const runOptions = (o: CodexOptions): RunOptions => ({ paths: o.paths, target: TARGET, home: o.targets.home, bin: o.bin, dryRun: o.dryRun, now: o.now });

export function tomlBlock(bin: string): string {
  return [
    "# lightwell:start v1 (managed by `taste install codex`; edits inside are replaced)",
    `[mcp_servers.${MCP_NAME}]`,
    `command = ${JSON.stringify(bin)}`,
    'args = ["mcp"]',
    "# lightwell:end",
    "",
  ].join("\n");
}

function parseToml(text: string, file: string, what: string): Record<string, any> {
  try {
    return Bun.TOML.parse(text) as Record<string, any>;
  } catch (e) {
    throw new CliError(EXIT.invalid, `${file} ${what} (${(e as Error).message}); it was not touched`);
  }
}

// A root-level `mcp_servers = {...}` or `mcp_servers.x = ...` cannot be extended by a `[mcp_servers.lightwell]` table in TOML 1.0.
// Bun's parser lets it pass, Codex's would not, so it is looked for in the text.
export function definesMcpServersAtRoot(text: string): boolean {
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (line.startsWith("[")) return false;
    if (/^mcp_servers\s*[=.]/.test(line)) return true;
  }
  return false;
}

// The managed `[mcp_servers.lightwell]` block. A table the owner wrote by hand is left alone.
function tomlInstallEdit(file: string, bin: string): { edit: Edit; note?: string } {
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const without = before === null ? "" : (stripBlock(before, TOML_MARKERS, undefined, file) ?? before);
  const current = parseToml(without, file, "is not valid TOML");
  if (definesMcpServersAtRoot(without)) throw new CliError(EXIT.invalid, `${file} defines mcp_servers inline, so a [mcp_servers.${MCP_NAME}] table cannot be added next to it; add it by hand. It was not touched`);
  if (current.mcp_servers && typeof current.mcp_servers === "object" && MCP_NAME in current.mcp_servers) {
    return { edit: { file, before, after: before }, note: `${file} already has [mcp_servers.${MCP_NAME}] that was not written by Lightwell; it was left as it is` };
  }
  const r = applyBlock(before, tomlBlock(bin), TOML_MARKERS, file);
  const parsed = parseToml(r.text, file, "would not be valid TOML after the install");
  if (parsed.mcp_servers?.[MCP_NAME]?.args?.[0] !== "mcp") throw new CliError(EXIT.invalid, `${file} would not hold [mcp_servers.${MCP_NAME}] after the install; it was not touched`);
  return { edit: { file, before, after: r.text, detail: `mcp_servers.${MCP_NAME}`, ...(r.added !== undefined ? { added: r.added } : {}) } };
}

function skillInstallEdit(file: string): Edit {
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  return { file, before, after: SKILL_TEXT, detail: "skill lightwell" };
}

export function skillUninstallEdit(file: string, rec: FileRecord | undefined): Edit {
  if (!existsSync(file)) return { file, before: null, after: null };
  const before = readFileSync(file, "utf8");
  if (!isLightwellSkill(before)) return { file, before, after: before };
  const restore = rec && !rec.created_file && rec.backup && existsSync(rec.backup) ? readFileSync(rec.backup, "utf8") : null;
  return { file, before, after: restore, detail: restore !== null && restore !== before ? "restored the file that was there before" : "skill lightwell" };
}

export function installCodex(o: CodexOptions): Report {
  const t = o.targets;
  const skill = skillFile(t.skillsDir);
  const edits: Edit[] = [];
  edits.push(
    jsonInstallEdit(t.hooks, "hooks UserPromptSubmit and SessionStart", (v) => {
      let created: string[] = [];
      for (const h of HOOKS) {
        const note = upsertHook(v, { event: h.event, command: `${shellQuote(o.bin)} hook ${h.sub}`, timeout: h.timeout, ...("matcher" in h ? { matcher: h.matcher } : {}) }, MARKER);
        created = union(created, note.created);
      }
      return created;
    }),
  );
  const toml = tomlInstallEdit(t.config, o.bin);
  edits.push(toml.edit, skillInstallEdit(skill), blockInstallEdit(t.agentsMd, renderAgentsBlock(o.paths.library), MD_MARKERS, "Lightwell block"));

  const notes: string[] = [];
  if (toml.note) notes.push(toml.note);
  notes.push("Codex asks you to review new hooks once: start codex, type /hooks and trust the two Lightwell entries (hooks are skipped until then)");
  if (existsSync(t.agentsOverride)) notes.push(`${t.agentsOverride} exists and takes precedence over AGENTS.md, so Codex will not read the Lightwell block until it is copied there`);
  return runInstall(runOptions(o), edits, notes);
}

export function uninstallCodex(o: CodexOptions): Report {
  const t = o.targets;
  const rec = readManifest(o.paths).installs[recordKey(TARGET, t.home)];
  const recOf = (file: string): FileRecord | undefined => rec?.files.find((f) => f.path === file);
  const skill = skillFile(t.skillsDir);
  const edits: Edit[] = [
    jsonUninstallEdit(t.hooks, "hook entries", recOf(t.hooks), (v, created) => removeHooks(v, { created, marker: MARKER })),
    blockUninstallEdit(t.config, TOML_MARKERS, recOf(t.config), `mcp_servers.${MCP_NAME}`),
    skillUninstallEdit(skill, recOf(skill)),
    blockUninstallEdit(t.agentsMd, MD_MARKERS, recOf(t.agentsMd), "Lightwell block"),
  ];
  return runUninstall(runOptions(o), edits);
}
