import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT, taste, type Sandbox } from "./helpers.ts";

export const FIXTURE_HOME = join(ROOT, "tests", "fixtures", "home");
export const FIXTURE_PROJECTS = join(ROOT, "tests", "fixtures", "projects");
// Any existing file works as the binary a config points at: the installers only write its path.
export const FAKE_BIN = join(ROOT, "tests", "fixtures", "bin", "fake-yt-dlp");

export const readJson = (file: string): any => JSON.parse(readFileSync(file, "utf8"));

// What `jq -S .` prints: keys sorted at every level.
const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
export const canon = (file: string): string => JSON.stringify(sorted(readJson(file)), null, 2);

export function copyFixtureHome(sb: Sandbox): void {
  cpSync(FIXTURE_HOME, sb.fakeHome, { recursive: true });
}

export function copyProject(sb: Sandbox, name: "none" | "claude-noimport" | "claude-import", as = "proj"): string {
  const dest = join(sb.root, as);
  cpSync(join(FIXTURE_PROJECTS, name), dest, { recursive: true });
  return dest;
}

// Every file under a folder with its bytes, for before and after comparisons. Missing folders are empty.
export function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[p.slice(dir.length)] = readFileSync(p).toString("latin1");
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

// Directories included, so a leftover empty folder shows up.
export function entries(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      out.push(p.slice(dir.length));
      if (e.isDirectory()) walk(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

export function mtimes(dir: string): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[p] = statSync(p).mtimeMs;
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

// Files under the given folders whose text mentions lightwell (any case): `rg -il lightwell`.
export function residue(...dirs: string[]): string[] {
  return dirs.flatMap((d) => Object.entries(tree(d)).filter(([, text]) => /lightwell/i.test(text)).map(([p]) => d + p));
}

export const installArgs = (target: string, sb: Sandbox, extra: string[] = []): string[] => ["install", target, "--home", sb.fakeHome, "--bin", FAKE_BIN, ...extra];
export const uninstallArgs = (target: string, sb: Sandbox, extra: string[] = []): string[] => ["uninstall", target, "--home", sb.fakeHome, ...extra];

export const runInstall = (sb: Sandbox, target: string, extra: string[] = [], env: Record<string, string> = {}) => taste(sb, installArgs(target, sb, extra), { env });
export const runUninstall = (sb: Sandbox, target: string, extra: string[] = [], env: Record<string, string> = {}) => taste(sb, uninstallArgs(target, sb, extra), { env });

export function ensureDir(dir: string): string {
  mkdirSync(dir, { recursive: true });
  return dir;
}
