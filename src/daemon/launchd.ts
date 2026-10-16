import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";
import type { Paths } from "../core/paths.ts";
import template from "../../integrations/launchd/com.lightwell.daemon.plist.tmpl" with { type: "text" };

export const DEFAULT_LABEL = "com.lightwell.daemon";
const EXTRA_PATH = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];

export const TEST_LABEL = "com.lightwell.daemon.test";
const REAL_LABELS = new Set([DEFAULT_LABEL, "com.lightwell.agent"]);
const sandboxed = (env: Record<string, string | undefined> = process.env): boolean => !!(env.TASTE_HOME?.trim() || env.TASTE_STATE?.trim());

// A sandboxed run (TASTE_HOME or TASTE_STATE set) defaults to the test label, never the owner's.
export const labelFor = (flag?: string, env: Record<string, string | undefined> = process.env): string =>
  flag || env.TASTE_DAEMON_LABEL || (sandboxed(env) ? TEST_LABEL : DEFAULT_LABEL);
export const defaultPlistDir = (): string => join(homedir(), "Library", "LaunchAgents");
export const plistPathFor = (label: string, dir = defaultPlistDir()): string => join(dir, `${label}.plist`);
const domain = (): string => `gui/${process.getuid?.() ?? 501}`;

const xml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The command that starts this same program as a daemon: the compiled binary, or bun plus the entry script.
export function selfCommand(env: Record<string, string | undefined> = process.env): string[] {
  if (env.TASTE_BIN) return [env.TASTE_BIN];
  if (import.meta.path.startsWith("/$bunfs/")) return [process.execPath];
  return [process.execPath, join(import.meta.dir, "..", "cli", "main.ts")];
}

export function renderPlist(opts: { label: string; program: string[]; env: Record<string, string>; logFile: string }): string {
  const indent = (s: string, n: number) => " ".repeat(n) + s;
  const args = opts.program.map((a) => indent(`<string>${xml(a)}</string>`, 4)).join("\n");
  const env = Object.entries(opts.env)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${indent(`<key>${xml(k)}</key>`, 4)}\n${indent(`<string>${xml(v)}</string>`, 4)}`)
    .join("\n");
  // Replacer functions, so a `$` in a path is never read as a replacement pattern.
  return template
    .replace("{{LABEL}}", () => xml(opts.label))
    .replace("{{PROGRAM_ARGUMENTS}}", () => args)
    .replace("{{ENVIRONMENT}}", () => env)
    .replaceAll("{{LOG_FILE}}", () => xml(opts.logFile));
}

// Every TASTE_* variable set at install time travels with the job, plus a PATH that can find magick, ffmpeg and friends.
export function installEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (k.startsWith("TASTE_") && v !== undefined) out[k] = v;
  const path = [...(env.PATH ?? "").split(":").filter(Boolean), ...EXTRA_PATH];
  out.PATH = [...new Set(path)].join(":");
  return out;
}

// Where each label's plist was written, so `uninstall` finds it without being told the folder again.
const recordFile = (paths: Paths): string => join(paths.state, "launchd-installs.json");

function readRecord(paths: Paths): Record<string, string> {
  try {
    return JSON.parse(readFileSync(recordFile(paths), "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

function writeRecord(paths: Paths, rec: Record<string, string>): void {
  mkdirSync(paths.state, { recursive: true });
  if (Object.keys(rec).length === 0) rmSync(recordFile(paths), { force: true });
  else writeFileSync(recordFile(paths), JSON.stringify(rec, null, 1) + "\n");
}

function refuseRealLabel(name: string): void {
  if (sandboxed() && REAL_LABELS.has(name)) throw new CliError(EXIT.conflict, `TASTE_HOME or TASTE_STATE is set, so this is a test run, and it may not touch ${name}. Use a label that ends in .test.`);
}

// Every launchctl call goes through here. TASTE_LAUNCHCTL names a stub in place of the real tool, and a sandboxed run
// may never name the owner's own jobs, whatever tool it uses.
function launchctl(args: string[]): { code: number; out: string } {
  for (const a of args) refuseRealLabel((a.split("/").pop() ?? "").replace(/\.plist$/, ""));
  const p = Bun.spawnSync([process.env.TASTE_LAUNCHCTL || "launchctl", ...args], { stdout: "pipe", stderr: "pipe", timeout: 15_000 });
  return { code: p.exitCode ?? 1, out: p.stdout.toString() + p.stderr.toString() };
}

export const isLoaded = (label: string): boolean => launchctl(["print", `${domain()}/${label}`]).code === 0;

export function bootout(label: string): boolean {
  return launchctl(["bootout", `${domain()}/${label}`]).code === 0;
}

export function install(paths: Paths, opts: { label: string; plistDir?: string; env?: Record<string, string | undefined> }): { label: string; plist: string } {
  refuseRealLabel(opts.label);
  const plist = plistPathFor(opts.label, opts.plistDir);
  mkdirSync(join(plist, ".."), { recursive: true });
  mkdirSync(paths.logs, { recursive: true });
  const text = renderPlist({ label: opts.label, program: [...selfCommand(opts.env), "daemon", "run"], env: installEnv(opts.env), logFile: join(paths.logs, "daemon.log") });
  writeFileSync(plist, text, { mode: 0o644 });
  if (isLoaded(opts.label)) bootout(opts.label);
  let res = launchctl(["bootstrap", domain(), plist]);
  if (res.code !== 0) {
    Bun.sleepSync(400);
    res = launchctl(["bootstrap", domain(), plist]);
  }
  if (res.code !== 0) throw new CliError(EXIT.error, `launchctl could not load ${opts.label}: ${res.out.trim()}`);
  writeRecord(paths, { ...readRecord(paths), [opts.label]: plist });
  return { label: opts.label, plist };
}

export function uninstall(paths: Paths, opts: { label: string; plistDir?: string }): { label: string; plist: string; wasLoaded: boolean } {
  refuseRealLabel(opts.label);
  const rec = readRecord(paths);
  const plist = opts.plistDir || !rec[opts.label] ? plistPathFor(opts.label, opts.plistDir) : rec[opts.label]!;
  const wasLoaded = isLoaded(opts.label);
  if (wasLoaded) bootout(opts.label);
  for (let i = 0; i < 20 && isLoaded(opts.label); i++) Bun.sleepSync(100);
  for (const f of new Set([plist, rec[opts.label]].filter((x): x is string => !!x))) if (existsSync(f)) rmSync(f);
  if (rec[opts.label]) {
    delete rec[opts.label];
    writeRecord(paths, rec);
  }
  if (isLoaded(opts.label)) throw new CliError(EXIT.error, `${opts.label} is still loaded after bootout`);
  return { label: opts.label, plist, wasLoaded };
}

export function kickstart(label: string): boolean {
  return launchctl(["kickstart", "-k", `${domain()}/${label}`]).code === 0;
}

export function bootstrapExisting(paths: Paths, label: string, plistDir?: string): boolean {
  refuseRealLabel(label);
  const plist = plistDir ? plistPathFor(label, plistDir) : (readRecord(paths)[label] ?? plistPathFor(label));
  return existsSync(plist) && launchctl(["bootstrap", domain(), plist]).code === 0;
}
