import { existsSync, realpathSync, rmSync } from "node:fs";
import { userInfo } from "node:os";
import { join, resolve } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";
import { Session, readRecord, recordKey, type CaptureOpts } from "./capture-common.ts";
import type { Report } from "./manifest.ts";

export const AGENT_LABEL = "com.lightwell.agent";
export const APP_NAME = "Lightwell Agent.app";
export const AGENT_EXECUTABLE = "Contents/MacOS/lightwell-agent";
const REAL_DEFAULTS_DOMAIN = "com.apple.screencapture";

export const defaultsDomain = (env: Record<string, string | undefined>): string => env.TASTE_DEFAULTS_DOMAIN || REAL_DEFAULTS_DOMAIN;
export const agentAppPath = (home: string, prefix?: string): string => join(prefix ?? join(home, "Applications"), APP_NAME);
export const agentPlistPath = (home: string, label = AGENT_LABEL, dir?: string): string => join(dir ?? join(home, "Library", "LaunchAgents"), `${label}.plist`);

function run(cmd: string[]): { code: number; out: string } {
  const p = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe", timeout: 15_000 });
  return { code: p.exitCode ?? 1, out: p.stdout.toString().trim() };
}

export function readDefault(domain: string, key: string): string | null {
  const r = run(["defaults", "read", domain, key]);
  return r.code === 0 ? r.out : null;
}

// Puts a macOS default back; a null value deletes the key. The screenshot folder needs SystemUIServer to notice the change.
export function putDefault(domain: string, key: string, value: string | null): void {
  if (value === null) run(["defaults", "delete", domain, key]);
  else run(["defaults", "write", domain, key, value]);
  if (domain === REAL_DEFAULTS_DOMAIN) run(["killall", "SystemUIServer"]);
}

type Env = Record<string, string | undefined>;

// The account's real home folder from the passwd database (`id -P`, field 9). Neither $HOME nor os.userInfo() is used,
// because Bun's userInfo().homedir follows $HOME and a test can spoof that.
let realHome: string | null = null;
export function realHomeDir(): string {
  if (realHome) return realHome;
  try {
    const p = Bun.spawnSync(["/usr/bin/id", "-P"], { stdout: "pipe", stderr: "ignore", timeout: 5000 });
    const dir = p.stdout.toString().trim().split(":")[8];
    if (p.exitCode === 0 && dir) return (realHome = dir);
  } catch {
    /* fall through */
  }
  return (realHome = userInfo().homedir);
}
const resolved = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
export const isRealHome = (home: string): boolean => resolve(home) === resolve(realHomeDir()) || resolved(home) === resolved(realHomeDir());
export const isSandboxed = (env: Env): boolean => !!(env.TASTE_HOME?.trim() || env.TASTE_STATE?.trim());
const uidDomain = (): string => `gui/${process.getuid?.() ?? 501}`;
export const launchdDomain = uidDomain;

// Every launchctl call goes through here: the stub named by TASTE_LAUNCHCTL, or the real launchctl for the owner's own home
// outside a sandbox. Anything else gets null, so a test run can never stop the owner's jobs.
export function launchctlFor(home: string, env: Env, noLoad = false): ((args: string[]) => { code: number; out: string }) | null {
  if (noLoad) return null;
  const stub = env.TASTE_LAUNCHCTL;
  if (!stub && !(isRealHome(home) && !isSandboxed(env))) return null;
  return (args) => run([stub || "launchctl", ...args]);
}

export function refuseSandboxedRealHome(home: string, explicitHome: boolean, env: Env): void {
  if (isSandboxed(env) && (!explicitHome || isRealHome(home))) {
    throw new CliError(EXIT.conflict, "TASTE_HOME or TASTE_STATE is set, so this is a test run, but it would use your real home folder. Pass --home <a folder that is not your home> so your real LaunchAgents and apps are not touched.");
  }
}

export function installHotkey(o: CaptureOpts): Report {
  const s = new Session("hotkey", "install", o.paths, o.home, o.bin ?? "", o.dryRun);
  s.note("The hotkey is replaced by Lightwell.app. Install Lightwell.app, open it, and press Ctrl+Cmd+K there. Nothing was written.");
  return s.report();
}

export function uninstallHotkey(o: CaptureOpts): Report {
  if (isSandboxed(o.env) && isRealHome(o.home)) refuseSandboxedRealHome(o.home, true, o.env);
  const s = new Session("hotkey", "uninstall", o.paths, o.home, o.bin ?? "", o.dryRun);
  const rec = readRecord(o.paths, recordKey("hotkey", o.home));
  const label = rec?.launchd?.label ?? o.label ?? AGENT_LABEL;
  const plist = rec?.launchd?.plist ?? agentPlistPath(o.home, label, o.plistDir);

  const lc = launchctlFor(o.home, o.env, o.noLoad);
  if (lc && rec) {
    s.command(`launchctl bootout ${uidDomain()}/${label}`);
    if (!o.dryRun) lc(["bootout", `${uidDomain()}/${label}`]);
  } else if (rec?.launchd?.loaded) s.note(`launchctl was not used for this home, so ${label} may still be loaded; run launchctl bootout ${uidDomain()}/${label}`);
  s.restore(plist);
  const app = rec?.app ?? agentAppPath(o.home, o.prefix);
  if (existsSync(app)) {
    s.changes.push({ file: app, action: "delete" });
    if (!o.dryRun) rmSync(app, { recursive: true, force: true });
  }
  if (rec?.defaults) {
    const d = rec.defaults;
    s.command(d.old === null ? `defaults delete ${d.domain} ${d.key}` : `defaults write ${d.domain} ${d.key} ${d.old}`);
    if (!o.dryRun) putDefault(d.domain, d.key, d.old);
  }
  s.forget();
  return s.report();
}

export function hotkeyStatus(home: string, label = AGENT_LABEL): { status: "installed" | "missing"; detail: string } {
  const plist = agentPlistPath(home, label);
  return existsSync(plist) && existsSync(join(agentAppPath(home), AGENT_EXECUTABLE)) ? { status: "installed", detail: plist } : { status: "missing", detail: `no ${plist}` };
}
