import { setPriority } from "node:os";
import { findTool } from "../core/tools.ts";

export class ToolMissing extends Error {
  constructor(public tool: string) {
    super(`missing-${tool}`);
  }
}

export interface RunOptions {
  timeoutMs?: number;
  cwd?: string;
  env?: Record<string, string | undefined>;
  stdin?: string;
}

export interface RunResult {
  code: number;
  stdout: Uint8Array;
  stderr: string;
  timedOut: boolean;
  ms: number;
}

export const text = (r: RunResult): string => new TextDecoder().decode(r.stdout);

export function json<T = any>(r: RunResult): T {
  return JSON.parse(text(r)) as T;
}

export function requireTool(name: string, env: Record<string, string | undefined> = process.env): string {
  const path = findTool(name, env);
  if (!path) throw new ToolMissing(name);
  return path;
}

// Worker children run at nice 10 so a drain never competes with the owner's foreground work.
export async function run(argv: string[], opts: RunOptions = {}): Promise<RunResult> {
  const t0 = performance.now();
  const proc = Bun.spawn(argv, {
    cwd: opts.cwd,
    env: (opts.env ?? process.env) as Record<string, string>,
    stdin: opts.stdin === undefined ? "ignore" : "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  try {
    setPriority(proc.pid, 10);
  } catch {
    /* the child may already be gone */
  }
  if (opts.stdin !== undefined) {
    proc.stdin!.write(opts.stdin);
    proc.stdin!.end();
  }
  let timedOut = false;
  const timer = opts.timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        proc.kill("SIGKILL");
      }, opts.timeoutMs)
    : null;
  try {
    const [out, err, code] = await Promise.all([new Response(proc.stdout).arrayBuffer(), new Response(proc.stderr).text(), proc.exited]);
    return { code, stdout: new Uint8Array(out), stderr: err.slice(0, 2000), timedOut, ms: performance.now() - t0 };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Runs a helper by tool name; the result of a failed run is returned, a missing tool throws ToolMissing.
export async function runTool(name: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return run([requireTool(name, opts.env), ...args], opts);
}
