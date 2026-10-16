import { request } from "node:http";
import { createServer } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startDaemon, type DaemonHandle, type StartOptions } from "../src/daemon/server.ts";
import { resolvePaths, type Paths } from "../src/core/paths.ts";
import { ROOT, type Sandbox } from "./helpers.ts";

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });
}

export const pathsOf = (sb: Sandbox): Paths => resolvePaths({ TASTE_HOME: sb.home, TASTE_STATE: sb.state, TASTE_CACHE: sb.cache, TASTE_LOGS: sb.logs });

export interface Raw {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json<T = any>(): T;
}

// node:http, because it lets a test send a spoofed Host header or an un-normalised path.
export function raw(port: number, opts: { method?: string; path: string; headers?: Record<string, string>; body?: string | Buffer }): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path, headers: { host: `127.0.0.1:${port}`, ...(opts.headers ?? {}) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json: <T>() => JSON.parse(text) as T });
      });
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

export interface Api {
  port: number;
  token: string;
  get(path: string, headers?: Record<string, string>): Promise<Raw>;
  send(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Raw>;
}

export function apiFor(port: number, token: string): Api {
  const auth = { authorization: `Bearer ${token}` };
  return {
    port,
    token,
    get: (path, headers) => raw(port, { path, headers: { ...auth, ...headers } }),
    send: (method, path, body, headers) =>
      raw(port, {
        method,
        path,
        headers: { ...auth, "x-lightwell": "1", ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
  };
}

export interface TestDaemon extends Api {
  handle: DaemonHandle;
  paths: Paths;
  stop(): Promise<void>;
}

// A daemon running inside the test process, so a test can reach its internals and inject an enricher.
export async function startTestDaemon(sb: Sandbox, opts: Partial<StartOptions> = {}): Promise<TestDaemon> {
  const paths = pathsOf(sb);
  const handle = await startDaemon({ paths, port: await freePort(), appDir: null, log: () => {}, retryMs: 200, reconcileMs: 500, enricher: null, ...opts });
  const api = apiFor(handle.port, handle.token);
  return { ...api, handle, paths, stop: () => handle.stop() };
}

function tasteCommand(): string[] {
  if (process.env.TASTE_BIN) return [process.env.TASTE_BIN];
  return [process.execPath, join(ROOT, "src", "cli", "main.ts")];
}

export interface DaemonProc extends Api {
  proc: ReturnType<typeof Bun.spawn>;
  stop(): Promise<number>;
  logs(): string;
}

// The real thing: `taste daemon run` as a child process.
export async function startDaemonProcess(sb: Sandbox, env: Record<string, string> = {}): Promise<DaemonProc> {
  const port = await freePort();
  const proc = Bun.spawn([...tasteCommand(), "daemon", "run"], {
    cwd: ROOT,
    env: { ...sb.env, TASTE_PORT: String(port), TASTE_NO_ENRICH: "1", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  let logs = "";
  const pump = async (s: ReadableStream<Uint8Array>) => {
    for await (const chunk of s) logs += new TextDecoder().decode(chunk);
  };
  void pump(proc.stdout as ReadableStream<Uint8Array>);
  void pump(proc.stderr as ReadableStream<Uint8Array>);
  const infoFile = join(sb.state, "daemon.json");
  const deadline = Date.now() + 15_000;
  let actual = 0;
  while (Date.now() < deadline) {
    try {
      actual = JSON.parse(readFileSync(infoFile, "utf8")).port;
      const r = await raw(actual, { path: "/health" });
      if (r.status === 200) break;
    } catch {
      /* not up yet */
    }
    await Bun.sleep(50);
  }
  if (!actual) {
    proc.kill();
    throw new Error(`daemon did not start: ${logs}`);
  }
  const token = readFileSync(join(sb.state, "token"), "utf8").trim();
  const api = apiFor(actual, token);
  return {
    ...api,
    proc,
    logs: () => logs,
    stop: async () => {
      proc.kill("SIGTERM");
      return await proc.exited;
    },
  };
}
