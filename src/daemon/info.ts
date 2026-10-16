import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Paths } from "../core/paths.ts";

export const DAEMON_FILE = "daemon.json";
export const PAUSE_FILE = "daemon.paused";

export type Supervisor = "app" | "launchd" | "none";

export interface DaemonInfo {
  pid: number;
  port: number;
  started_at: string;
  version: string;
  library: string;
  supervisor?: Supervisor;
}

export const daemonFile = (paths: Paths): string => join(paths.state, DAEMON_FILE);
export const pauseFile = (paths: Paths): string => join(paths.state, PAUSE_FILE);

export const appLockFile = (paths: Paths): string => join(paths.state, "app.lock");

// Lightwell.app holds an exclusive flock on <state>/app.lock while it runs. A non-blocking probe with lockf(1) says whether
// anyone holds it, so a recycled pid in a stale file cannot count as the app. The pid in the file (its first number) only
// names the holder, and decides on its own only when lockf cannot run.
// Returns the holder's pid (0 if the file names none), or null when no app holds the lock.
export function appLockHolder(paths: Paths): number | null {
  const file = appLockFile(paths);
  if (!existsSync(file)) return null;
  let filePid = 0;
  try {
    filePid = Number(/\d+/.exec(readFileSync(file, "utf8"))?.[0]) || 0;
  } catch {
    /* unreadable: the probe still decides */
  }
  try {
    const probe = Bun.spawnSync(["/usr/bin/lockf", "-k", "-t", "0", file, "/usr/bin/true"], { stdout: "ignore", stderr: "ignore", stdin: "ignore", timeout: 3000 });
    if (probe.exitCode === 0) return null;
    if (probe.exitCode === 75) return filePid;
  } catch {
    /* lockf missing: fall back to the pid */
  }
  return filePid > 1 && pidAlive(filePid) ? filePid : null;
}

export const isPaused = (paths: Paths): boolean => existsSync(pauseFile(paths));

export function setPaused(paths: Paths, paused: boolean): void {
  if (paused) writeFileSync(pauseFile(paths), `${new Date().toISOString()}\n`);
  else rmSync(pauseFile(paths), { force: true });
}

// --supervised means the Lightwell app started this daemon. Otherwise a parent of pid 1 means launchd did.
// TASTE_SUPERVISOR overrides the guess (app, launchd or none).
export function detectSupervisor(opts: { supervised?: boolean; env?: Record<string, string | undefined>; ppid?: number } = {}): Supervisor {
  if (opts.supervised) return "app";
  const forced = (opts.env ?? process.env).TASTE_SUPERVISOR;
  if (forced === "app" || forced === "launchd" || forced === "none") return forced;
  return (opts.ppid ?? process.ppid) === 1 ? "launchd" : "none";
}

// <state>/daemon.json is where clients learn the port (it can move if the wanted one was busy).
export function readDaemonInfo(paths: Paths): DaemonInfo | null {
  try {
    const info = JSON.parse(readFileSync(daemonFile(paths), "utf8")) as DaemonInfo;
    return typeof info.pid === "number" && typeof info.port === "number" ? info : null;
  } catch {
    return null;
  }
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}
