import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";

export interface Paths {
  library: string;
  state: string;
  cache: string;
  logs: string;
}

let homeOverride: string | null = null;

export function setHomeOverride(dir: string | null): void {
  homeOverride = dir;
}

export function expandTilde(p: string, home: string = homedir()): string {
  if (p === "~") return home;
  if (p.startsWith("~/")) return join(home, p.slice(2));
  return p;
}

function envDir(env: Record<string, string | undefined>, key: string): string | null {
  const v = env[key];
  return v && v.trim() !== "" ? resolve(expandTilde(v.trim())) : null;
}

function libraryFromConfig(state: string): string | null {
  try {
    const cfg = JSON.parse(readFileSync(join(state, "config.json"), "utf8")) as { library?: unknown };
    return typeof cfg.library === "string" && cfg.library !== "" ? resolve(expandTilde(cfg.library)) : null;
  } catch {
    return null;
  }
}

export const defaultStateDir = (home: string = homedir()): string => join(home, "Library", "Application Support", "Lightwell");
export const defaultCacheDir = (home: string = homedir()): string => join(home, "Library", "Caches", "Lightwell");

// Precedence for the library: --home, TASTE_HOME, config.json "library", ~/Taste.
export function resolvePaths(env: Record<string, string | undefined> = process.env): Paths {
  const home = homedir();
  const state = envDir(env, "TASTE_STATE") ?? defaultStateDir(home);
  const cache = envDir(env, "TASTE_CACHE") ?? defaultCacheDir(home);
  const logs = envDir(env, "TASTE_LOGS") ?? join(home, "Library", "Logs", "Lightwell");
  const library =
    (homeOverride ? resolve(expandTilde(homeOverride)) : null) ??
    envDir(env, "TASTE_HOME") ??
    libraryFromConfig(state) ??
    join(home, "Taste");
  return { library, state, cache, logs };
}

export function isInside(child: string, parent: string): boolean {
  const c = resolve(child);
  const p = resolve(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
}

export const framesDir = (p: Paths) => join(p.library, "frames");
export const assetsDir = (p: Paths) => join(p.library, "assets");
export const stripsDir = (p: Paths) => join(p.library, "strips");
export const sheetsDir = (p: Paths) => join(p.library, "sheets");
export const inboxDir = (p: Paths) => join(p.library, "inbox");
export const letGoDir = (p: Paths) => join(p.library, "let-go");
export const indexDir = (p: Paths) => join(p.library, "index");
export const dbPath = (p: Paths) => join(p.cache, "index.sqlite");
export const configPath = (p: Paths) => join(p.state, "config.json");
export const tokenPath = (p: Paths) => join(p.state, "token");
export const queueDir = (p: Paths) => join(p.state, "queue");
export const recentPath = (p: Paths) => join(p.state, "recent-captures.json");

export function envPort(env: Record<string, string | undefined> = process.env): number | null {
  const n = Number(env.TASTE_PORT);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
}
