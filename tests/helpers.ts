import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "..");
export const FIXTURES = join(ROOT, "tests", "fixtures");
export const IMAGES = join(FIXTURES, "images");

export interface Sandbox {
  root: string;
  env: Record<string, string>;
  home: string;
  state: string;
  cache: string;
  logs: string;
  fakeHome: string;
  cleanup(): void;
}

export function sandbox(): Sandbox {
  const base = process.env.LW_SANDBOX_ROOT || tmpdir();
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, "lw-test-"));
  const s = {
    root,
    home: join(root, "lib"),
    state: join(root, "state"),
    cache: join(root, "cache"),
    logs: join(root, "logs"),
    fakeHome: join(root, "home"),
  };
  for (const d of Object.values(s)) if (d !== root) mkdirSync(d, { recursive: true });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
  Object.assign(env, {
    TASTE_HOME: s.home,
    TASTE_STATE: s.state,
    TASTE_CACHE: s.cache,
    TASTE_LOGS: s.logs,
    FAKE_HOME: s.fakeHome,
    TASTE_PORT: "47999",
    TASTE_DAEMON_LABEL: "com.lightwell.daemon.test",
  });
  return { env, ...s, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  json<T = any>(): T;
}

function tasteCommand(): string[] {
  if (process.env.TASTE_BIN) return [process.env.TASTE_BIN];
  return [process.execPath, join(ROOT, "src", "cli", "main.ts")];
}

export async function taste(
  sb: Sandbox,
  args: string[],
  opts: { cwd?: string; stdin?: string; env?: Record<string, string> } = {},
): Promise<RunResult> {
  const proc = Bun.spawn([...tasteCommand(), ...args], {
    cwd: opts.cwd ?? ROOT,
    env: { ...sb.env, ...(opts.env ?? {}) },
    stdin: opts.stdin !== undefined ? new TextEncoder().encode(opts.stdin) : "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr, json: <T>() => JSON.parse(stdout) as T };
}

export function frameFiles(sb: Sandbox): string[] {
  try {
    return readdirSync(join(sb.home, "frames")).filter((f) => f.endsWith(".md")).sort();
  } catch {
    return [];
  }
}

export function fixture(name: string): string {
  return join(IMAGES, name);
}

// Small deterministic PRNG for property-style tests.
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
