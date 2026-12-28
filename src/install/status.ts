import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import type { Paths } from "../core/paths.ts";
import { isOurShim, parseShimTarget, shimPath } from "./bin.ts";
import { PATH_LINE } from "./shim.ts";
import { MD_MARKERS, TOML_MARKERS, recordedProjects } from "./agents-md.ts";
import { claudeTargets } from "./claude.ts";
import { codexTargets } from "./codex.ts";
import { cursorTargets } from "./cursor.ts";
import { geminiTargets } from "./gemini.ts";
import { isObj } from "./harness-common.ts";
import type { Json } from "./merge-json.ts";
import { isLightwellSkill, skillFile } from "./skill.ts";

export type IntegrationState = "installed" | "installed-unverified" | "partial" | "not found";

export interface Integration {
  harness: string;
  status: IntegrationState;
  detail: string;
  // Whether the harness itself looks present on this Mac (a PATH lookup or an app bundle; nothing is run).
  cli_found: boolean | null;
  // Claude Code only: whether the opt-in per-prompt hook is installed. It is not needed for a complete install.
  every_prompt?: boolean;
  project?: string;
}

// Claude Code was confirmed on the real tool (scripts/live-claude.sh, M4-T7). The others become "installed" once a live script
// has passed and recorded it in <state>/live-verified.json.
const VERIFIED_BY_DEFAULT = new Set(["claude", "agents-md"]);

export const verifiedFile = (paths: Paths): string => join(paths.state, "live-verified.json");

export function verifiedHarnesses(paths: Paths): Set<string> {
  const out = new Set(VERIFIED_BY_DEFAULT);
  try {
    const v: unknown = JSON.parse(readFileSync(verifiedFile(paths), "utf8"));
    if (isObj(v)) for (const [k, when] of Object.entries(v)) if (typeof when === "string") out.add(k);
  } catch {
    /* no live run recorded */
  }
  return out;
}

const text = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

function json(file: string): Json {
  try {
    const v: unknown = JSON.parse(text(file));
    return isObj(v) ? v : {};
  } catch {
    return {};
  }
}

const hookCommands = (value: Json, event: string): string[] => {
  const groups = isObj(value.hooks) ? value.hooks[event] : undefined;
  if (!Array.isArray(groups)) return [];
  return groups.flatMap((g: unknown) => (isObj(g) && Array.isArray(g.hooks) ? g.hooks : [g])).flatMap((h: unknown) => (isObj(h) && typeof h.command === "string" ? [h.command] : []));
};

const hasHook = (value: Json, event: string, marker: string): boolean => hookCommands(value, event).some((c) => c.includes(marker));
const hasMcp = (value: Json): boolean => isObj(value.mcpServers) && "lightwell" in value.mcpServers;
const hasBlock = (file: string, start: RegExp): boolean => text(file).split("\n").some((l) => start.test(l.replace(/\r$/, "")));
const hasSkill = (dir: string): boolean => {
  const f = skillFile(dir);
  return existsSync(f) && isLightwellSkill(text(f));
};
const hasTomlMcp = (file: string): boolean => {
  try {
    const v = Bun.TOML.parse(text(file)) as Json;
    return isObj(v.mcp_servers) && "lightwell" in v.mcp_servers;
  } catch {
    return hasBlock(file, TOML_MARKERS.start);
  }
};

function judge(harness: string, parts: Record<string, boolean>, verified: Set<string>, cli: boolean | null, unverifiedNote: string): Integration {
  const names = Object.keys(parts);
  const present = names.filter((n) => parts[n]);
  if (present.length === 0) return { harness, status: "not found", detail: "no Lightwell entries in its config files", cli_found: cli };
  if (present.length < names.length) return { harness, status: "partial", detail: `missing: ${names.filter((n) => !parts[n]).join(", ")}`, cli_found: cli };
  if (verified.has(harness)) return { harness, status: "installed", detail: names.join(", "), cli_found: cli };
  return { harness, status: "installed-unverified", detail: `${names.join(", ")}; ${unverifiedNote}`, cli_found: cli };
}

const found = (name: string): boolean => Bun.which(name) !== null;

export type ShimState = "ok" | "stale target" | "missing" | "not ours";

export interface ShimStatus {
  status: ShimState;
  path: string;
  target: string | null;
  on_path: boolean;
  detail: string;
  // The line to put in a shell profile when the shim works but ~/.local/bin is not on PATH. Lightwell never edits shell files.
  hint: string | null;
}

const runnable = (p: string): boolean => {
  try {
    const st = statSync(p);
    return st.isFile() && (st.mode & 0o111) !== 0;
  } catch {
    return false;
  }
};

const lstatExists = (p: string): boolean => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

export function shimStatus(opts: { home?: string; env?: Record<string, string | undefined> } = {}): ShimStatus {
  const home = opts.home ?? homedir();
  const env = opts.env ?? process.env;
  const path = shimPath(home);
  const on_path = (env.PATH ?? "").split(delimiter).some((d) => d && resolve(d) === dirname(path));
  const target = isOurShim(path) ? parseShimTarget(text(path)) : null;
  if (!lstatExists(path)) return { status: "missing", path, target: null, on_path, detail: `no ${path}; run taste install shim`, hint: null };
  if (!isOurShim(path) || target === null) return { status: "not ours", path, target: null, on_path, detail: `${path} was not written by Lightwell`, hint: null };
  if (!runnable(target)) return { status: "stale target", path, target, on_path, detail: `Lightwell is not at ${target}; open Lightwell, or run taste install shim`, hint: null };
  const hint = on_path ? null : PATH_LINE;
  return { status: "ok", path, target, on_path, detail: on_path ? `${path} runs ${target}` : `${path} runs ${target}; ${dirname(path)} is not on your PATH, so add this line to your shell profile to run taste bare: ${PATH_LINE}`, hint };
}

export function integrationStatuses(paths: Paths, opts: { home?: string; env?: Record<string, string | undefined> } = {}): Integration[] {
  const explicitHome = opts.home !== undefined;
  const home = opts.home ?? homedir();
  const env = opts.env ?? process.env;
  const verified = verifiedHarnesses(paths);
  const out: Integration[] = [];

  const c = claudeTargets(home, env, explicitHome);
  const settings = json(c.settings);
  const claude = judge("claude", { hooks: hasHook(settings, "SessionStart", " hook claude-session"), skill: hasSkill(c.skillsDir), mcp: hasMcp(json(c.claudeJson)), "instructions block": hasBlock(c.claudeMd, MD_MARKERS.start) }, verified, found("claude"), "");
  claude.every_prompt = hasHook(settings, "UserPromptSubmit", " hook claude-prompt");
  if (claude.status !== "not found") claude.detail += `; every-prompt mode ${claude.every_prompt ? "on" : "off"}`;
  out.push(claude);

  const x = codexTargets(home, env, explicitHome);
  const codexHooks = json(x.hooks);
  out.push(
    judge(
      "codex",
      { hooks: hasHook(codexHooks, "UserPromptSubmit", " hook codex-prompt") && hasHook(codexHooks, "SessionStart", " hook codex-session"), mcp: hasTomlMcp(x.config), skill: hasSkill(x.skillsDir), "agents block": hasBlock(x.agentsMd, MD_MARKERS.start) },
      verified,
      found("codex"),
      "hooks need a one-time trust in /hooks; not yet confirmed on a Codex that runs hooks",
    ),
  );

  const g = geminiTargets(home);
  const gemini = json(g.settings);
  out.push(
    judge("gemini", { hooks: hasHook(gemini, "BeforeAgent", " hook gemini-before-agent"), mcp: hasMcp(gemini), "context block": hasBlock(g.geminiMd, MD_MARKERS.start) }, verified, found("gemini"), "file shape follows the Gemini CLI docs, never run live"),
  );

  const u = cursorTargets(home);
  out.push(
    judge(
      "cursor",
      { hooks: hasHook(json(u.hooks), "sessionStart", " hook cursor-session"), mcp: hasMcp(json(u.mcp)) },
      verified,
      found("cursor") || existsSync("/Applications/Cursor.app"),
      "file shape follows the Cursor docs, never run live",
    ),
  );

  for (const project of recordedProjects(paths, home)) {
    const file = join(project, "AGENTS.md");
    const there = hasBlock(file, MD_MARKERS.start);
    out.push({ harness: "agents-md", status: there ? (verified.has("agents-md") ? "installed" : "installed-unverified") : "not found", detail: there ? file : `block missing from ${file}`, cli_found: null, project });
  }
  return out;
}
