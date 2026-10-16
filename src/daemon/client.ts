import { request } from "node:http";
import { readToken } from "./auth.ts";
import { pidAlive, readDaemonInfo } from "./info.ts";
import type { Paths } from "../core/paths.ts";

export interface DaemonReply<T = unknown> {
  status: number;
  body: T;
}

export class DaemonDown extends Error {}

// How clients (CLI, hooks, MCP) reach the daemon: loopback HTTP with the install token. No `fetch`, so the
// network audit (every fetch goes through src/net/fetch.ts) stays true. Rejects with DaemonDown when it cannot connect.
export function daemonRequest<T = unknown>(
  paths: Paths,
  method: string,
  path: string,
  body?: unknown,
  opts: { timeoutMs?: number } = {},
): Promise<DaemonReply<T>> {
  const info = readDaemonInfo(paths);
  const token = readToken(paths);
  if (!info || !token || !pidAlive(info.pid)) return Promise.reject(new DaemonDown("daemon is not running"));
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port: info.port,
        method,
        path,
        timeout: opts.timeoutMs ?? 700,
        headers: {
          host: `127.0.0.1:${info.port}`,
          authorization: `Bearer ${token}`,
          "x-lightwell": "1",
          ...(payload ? { "content-type": "application/json", "content-length": String(payload.length) } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed: unknown = text;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            /* non-JSON body is returned as text */
          }
          resolve({ status: res.statusCode ?? 0, body: parsed as T });
        });
      },
    );
    req.on("timeout", () => req.destroy(new DaemonDown("daemon did not answer in time")));
    req.on("error", (e) => reject(e instanceof DaemonDown ? e : new DaemonDown(e.message)));
    if (payload) req.write(payload);
    req.end();
  });
}

export interface DaemonState {
  running: boolean;
  pid?: number;
  port?: number;
  version?: string;
  uptime_ms?: number;
  queue?: unknown;
}

export async function daemonStatus(paths: Paths): Promise<DaemonState> {
  const info = readDaemonInfo(paths);
  if (!info || !pidAlive(info.pid)) return { running: false };
  try {
    const r = await daemonRequest<{ ok?: boolean; version?: string; uptime_ms?: number; queue?: unknown }>(paths, "GET", "/health", undefined, { timeoutMs: 400 });
    if (r.status === 200 && r.body?.ok) return { running: true, pid: info.pid, port: info.port, version: r.body.version, uptime_ms: r.body.uptime_ms, queue: r.body.queue };
  } catch {
    /* alive but not answering */
  }
  return { running: false, pid: info.pid, port: info.port };
}
