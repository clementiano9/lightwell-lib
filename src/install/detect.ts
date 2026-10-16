import { existsSync, readFileSync, realpathSync } from "node:fs";
import { delimiter, dirname, join, sep } from "node:path";

export type ToolId = "claude" | "codex" | "gemini" | "cursor";
type Env = Record<string, string | undefined>;

export interface ToolDetection {
  id: ToolId;
  name: string;
  detected: boolean;
  path: string | null;
  version: string | null;
  // Whether this version runs the hooks Lightwell installs. null when the version is unknown and the tool has a minimum.
  hooks_supported: boolean | null;
}

const PACKAGE: Partial<Record<ToolId, string>> = { claude: "@anthropic-ai/claude-code", codex: "@openai/codex", gemini: "@google/gemini-cli" };
const NAMES: Record<ToolId, string> = { claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI", cursor: "Cursor" };

// Lightwell installs UserPromptSubmit and SessionStart hooks. Codex gained UserPromptSubmit in 0.116.0 (hooks first shipped in 0.114);
// Gemini CLI turned hooks on by default in 0.26.0. Claude Code and Cursor have had them for longer than Lightwell supports.
export const MIN_HOOKS_VERSION: Partial<Record<ToolId, string>> = { codex: "0.116.0", gemini: "0.26.0" };

const SEMVER = /^(\d+)\.(\d+)\.(\d+)/;

export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i++) if (pa[i] !== pb[i]) return Number(pa[i]) - Number(pb[i]);
  return 0;
}

const readJson = (file: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

// Nothing is executed: the version comes from the npm package that owns the binary, or from a version folder in its real path
// (Homebrew Caskroom/codex/0.56.0/..., ~/.local/share/claude/versions/2.1.3).
export function versionFromPath(bin: string, pkg?: string): string | null {
  let real = bin;
  try {
    real = realpathSync(bin);
  } catch {
    /* a dangling link keeps its own path */
  }
  if (pkg) {
    let dir = dirname(real);
    for (let i = 0; i < 6; i++, dir = dirname(dir)) {
      const meta = readJson(join(dir, "package.json"));
      if (meta?.name === pkg && typeof meta.version === "string") return meta.version;
      if (dirname(dir) === dir) break;
    }
  }
  const segments = real.split(sep).filter((s) => /^\d+\.\d+\.\d+([-+][\w.]+)?$/.test(s));
  return segments.at(-1) ?? null;
}

const plistVersion = (app: string): string | null => {
  try {
    const text = readFileSync(join(app, "Contents", "Info.plist"), "utf8");
    return /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(text)?.[1] ?? null;
  } catch {
    return null;
  }
};

function hooksSupported(id: ToolId, version: string | null): boolean | null {
  const min = MIN_HOOKS_VERSION[id];
  if (!min) return true;
  return version && SEMVER.test(version) ? compareVersions(version, min) >= 0 : null;
}

// Where the tools usually live. An app started by LaunchServices gets PATH=/usr/bin:/bin:/usr/sbin:/sbin, so these are probed as well as PATH.
// The home-based folders follow the home being inspected. The two system folders are skipped in a sandboxed run (the owner's machine
// must not decide a test) unless LIGHTWELL_TOOL_DIRS names folders to use instead.
export function toolDirs(home: string, env: Env, sandboxed: boolean): string[] {
  const system = env.LIGHTWELL_TOOL_DIRS?.trim() ? env.LIGHTWELL_TOOL_DIRS.split(delimiter).filter(Boolean) : sandboxed ? [] : ["/opt/homebrew/bin", "/usr/local/bin"];
  return [join(home, ".claude", "local"), join(home, ".local", "bin"), join(home, ".bun", "bin"), join(home, ".npm-global", "bin"), ...system];
}

// A sandboxed run (TASTE_HOME or TASTE_STATE set) looks at <home>/Applications only, never the owner's /Applications.
export function detectTools(opts: { home: string; env?: Env; sandboxed?: boolean }): ToolDetection[] {
  const env = opts.env ?? process.env;
  const sandboxed = opts.sandboxed ?? !!(env.TASTE_HOME?.trim() || env.TASTE_STATE?.trim());
  const search = [env.PATH ?? "", ...toolDirs(opts.home, env, sandboxed)].filter(Boolean).join(delimiter);
  const which = (name: string): string | null => Bun.which(name, { PATH: search });
  const out: ToolDetection[] = [];
  for (const id of ["claude", "codex", "gemini"] as const) {
    const path = which(id);
    const version = path ? versionFromPath(path, PACKAGE[id]) : null;
    out.push({ id, name: NAMES[id], detected: path !== null, path, version, hooks_supported: path ? hooksSupported(id, version) : null });
  }
  const apps = [join(opts.home, "Applications", "Cursor.app"), ...(sandboxed ? [] : ["/Applications/Cursor.app"])];
  const app = apps.find((a) => existsSync(a)) ?? null;
  const cli = which("cursor");
  const version = app ? plistVersion(app) : null;
  out.push({ id: "cursor", name: NAMES.cursor, detected: app !== null || cli !== null, path: app ?? cli, version, hooks_supported: app || cli ? hooksSupported("cursor", version) : null });
  return out;
}
