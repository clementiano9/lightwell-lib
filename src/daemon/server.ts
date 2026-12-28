import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { openDb } from "../cache/db.ts";
import { indexOne, syncCache } from "../cache/indexer.ts";
import { loadConfig, type Config } from "../core/config.ts";
import type { Enricher } from "../core/enrich-iface.ts";
import { bundledResource } from "../core/bundle.ts";
import { emit } from "../core/emit.ts";
import { CliError, EXIT } from "../core/errors.ts";
import { writeFileAtomic } from "../core/fsutil.ts";
import { ensureLibrary } from "../core/library.ts";
import { envPort, queueDir, type Paths } from "../core/paths.ts";
import { listQueue } from "../core/queue.ts";
import { VERSION } from "../version.ts";
import { checkRequest, cookieValueFor, TokenStore } from "./auth.ts";
import type { Daemon, QueueStatus } from "./context.ts";
import { defaultEnricher } from "./enricher.ts";
import { backfillIdle } from "./timers.ts";
import { gatePage, wantsPage } from "./gate-page.ts";
import { daemonFile, detectSupervisor, pidAlive, readDaemonInfo, type DaemonInfo, type Supervisor } from "./info.ts";
import { errorResponse, HttpError, json, readJson, toHttpError, type Route, type RouteCtx } from "./http.ts";
import { rebuildDerived } from "./derived.ts";
import { allRoutes } from "./routes/index.ts";
import { startPhoneInbox, type PhoneInbox, type PhoneInboxOptions } from "./phone-inbox.ts";
import { exemplarVectors } from "../digest/semantic.ts";
import { createEmbedServer } from "../search/embed-server.ts";
import { startWatchers, type Watchers } from "./watch.ts";
import { createWorker, type Worker } from "./worker.ts";

const CSP = "default-src 'self'; img-src 'self' data: blob:; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'";
const INDEX_DEBOUNCE_MS = 2000;

export interface StartOptions {
  paths: Paths;
  port?: number;
  enricher?: Enricher | null;
  appDir?: string | null;
  // false starts the HTTP server only (no worker, watchers or timers)
  background?: boolean;
  retryMs?: number;
  reconcileMs?: number;
  // Phone inbox watcher settings; null turns it off. Without this the folder comes from TASTE_PHONE_INBOX or config.json.
  phoneInbox?: PhoneInboxOptions | null;
  // Who restarts this daemon; written to daemon.json. Without it the parent process decides.
  supervisor?: Supervisor;
  log?: (line: string) => void;
}

export interface DaemonHandle {
  d: Daemon;
  port: number;
  url: string;
  token: string;
  worker: Worker;
  stop(): Promise<void>;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// A request that changes something carries JSON or nothing at all. Routes that read a body already insist on it; this also
// covers routes that ignore the body, so a text/plain form post is turned away the same way everywhere.
function jsonOrEmpty(req: Request): boolean {
  const type = req.headers.get("content-type");
  if (type !== null) return /^application\/json\b/i.test(type);
  const length = req.headers.get("content-length");
  return (length === null || length === "0") && !req.headers.has("transfer-encoding");
}

// Raw request path as the client sent it. `new URL` would fold `..` away before the asset route could see it.
export function rawPathOf(reqUrl: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*([^?#]*)/i.exec(reqUrl);
  return m && m[1] ? m[1] : "/";
}

interface Compiled extends Route {
  re: RegExp;
  names: string[];
}

function compile(routes: Route[]): Compiled[] {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return routes.map((r) => {
    const names: string[] = [];
    // ":name" is one path segment, "*name" is the rest of the path.
    const src = r.pattern
      .split("/")
      .map((seg) => {
        if (seg.startsWith(":")) {
          names.push(seg.slice(1));
          return "([^/]+)";
        }
        if (seg.startsWith("*")) {
          names.push(seg.slice(1));
          return "(.+)";
        }
        return escape(seg);
      })
      .join("/");
    return { ...r, re: new RegExp(`^${src}$`), names };
  });
}

function match(routes: Compiled[], method: string, path: string): { route: Compiled; params: Record<string, string> } | "method" | null {
  let pathHit = false;
  for (const r of routes) {
    const m = r.re.exec(path);
    if (!m) continue;
    pathHit = true;
    if (r.method !== method && !(method === "HEAD" && r.method === "GET")) continue;
    const params: Record<string, string> = {};
    for (let i = 0; i < r.names.length; i++) {
      try {
        params[r.names[i]!] = decodeURIComponent(m[i + 1]!);
      } catch {
        throw new HttpError(400, "bad_request", "malformed path");
      }
    }
    return { route: r, params };
  }
  return pathHit ? "method" : null;
}

// Where the web app lives: TASTE_APP_DIR, next to the binary, or the repo checkout when run from source.
export function resolveAppDir(execPath: string = process.execPath): string | null {
  const here = dirname(execPath);
  const candidates = [
    process.env.TASTE_APP_DIR,
    bundledResource("app", execPath),
    join(here, "..", "app"),
    join(here, "app"),
    join(import.meta.dir, "..", "..", "app"),
  ].filter((p): p is string => !!p);
  for (const c of candidates) if (existsSync(join(c, "index.html"))) return resolve(c);
  return null;
}

const PLACEHOLDER = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lightwell</title><p style="font:16px system-ui;margin:3rem auto;max-width:32rem;padding:0 16px">Lightwell is running. The web app is not installed next to this build.</p>`;

function serveApp(d: Daemon, rawPath: string, head: boolean): Response | null {
  let rel: string;
  try {
    rel = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (rel === "/" || rel === "/index.html") {
    const body = d.appDir && existsSync(join(d.appDir, "index.html")) ? readFileSync(join(d.appDir, "index.html")) : PLACEHOLDER;
    return new Response(head ? null : body, { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": CSP, "cache-control": "no-cache" } });
  }
  if (!d.appDir) return null;
  if (rel.startsWith("/app/")) rel = rel.slice(4);
  const segs = rel.split("/").filter(Boolean);
  if (segs.some((s) => s === ".." || s === "." || s.includes("\0") || s.includes("\\"))) return null;
  const full = resolve(d.appDir, ...segs);
  if (!full.startsWith(d.appDir + sep)) return null;
  try {
    if (!statSync(full).isFile()) return null;
  } catch {
    return null;
  }
  const file = Bun.file(full);
  const headers: Record<string, string> = { "cache-control": "no-cache" };
  if (/\.html?$/i.test(full)) headers["content-security-policy"] = CSP;
  return new Response(head ? null : file, { headers: { ...headers, "content-type": file.type } });
}

const SECURITY_HEADERS: Record<string, string> = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cross-origin-resource-policy": "same-origin" };

function withHeaders(res: Response): Response {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!res.headers.has(k)) res.headers.set(k, v);
  return res;
}

export async function startDaemon(opts: StartOptions): Promise<DaemonHandle> {
  const { paths } = opts;
  const log = opts.log ?? ((m: string) => console.error(`${new Date().toISOString()} ${m}`));
  for (const dir of [paths.state, paths.cache, paths.logs]) mkdirSync(dir, { recursive: true });
  ensureLibrary(paths);

  const existing = readDaemonInfo(paths);
  if (existing && existing.pid !== process.pid && pidAlive(existing.pid)) {
    throw new CliError(EXIT.conflict, `a daemon is already running for this state folder (pid ${existing.pid}, port ${existing.port})`);
  }

  const tokens = new TokenStore(paths);
  const db: Database = openDb(paths);
  syncCache(db, paths);

  const routes = compile(allRoutes);
  const startedAt = Date.now();
  const idempotency = new Map<string, { at: number; status: number; body: unknown }>();
  let configCache: { mtime: number; config: Config } | null = null;
  let lastSync = Date.now();
  let derivedTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const background = opts.background !== false;
  const embedServer = createEmbedServer();

  const config = (): Config => {
    const file = join(paths.state, "config.json");
    let mtime = -1;
    try {
      mtime = statSync(file).mtimeMs;
    } catch {
      /* no config file: defaults */
    }
    // A file written a moment ago may have been written twice inside one timestamp tick, so it is not trusted from the cache yet.
    const settled = mtime === -1 || Date.now() - mtime > 2000;
    if (!configCache || configCache.mtime !== mtime || !settled) configCache = { mtime, config: loadConfig(paths).config };
    return configCache.config;
  };

  const wantedPort = opts.port ?? envPort() ?? config().port;
  const holder: { d?: Daemon; worker?: Worker; watchers?: Watchers; phone?: PhoneInbox | null } = {};

  const handle = async (req: Request): Promise<Response> => {
    const d = holder.d!;
    const rawPath = rawPathOf(req.url);
    let hit: ReturnType<typeof match>;
    try {
      hit = match(routes, req.method, rawPath);
    } catch (e) {
      return withHeaders(errorResponse(toHttpError(e)));
    }
    const route = hit && hit !== "method" ? hit.route : null;
    const verdict = checkRequest(req, { port: d.port, token: d.token(), publicRoute: route?.open === true });
    if (!verdict.ok) {
      if (verdict.status === 401 && wantsPage(req, rawPath)) return withHeaders(gatePage(req.method === "HEAD"));
      return withHeaders(json({ error: verdict.error, message: verdict.message }, verdict.status));
    }
    try {
      if (MUTATING.has(req.method) && !jsonOrEmpty(req)) throw new HttpError(415, "unsupported_media_type", "send Content-Type: application/json");
      if (route && hit && hit !== "method") {
        const url = new URL(req.url);
        const c: RouteCtx = { d, req, url, rawPath, params: hit.params, query: url.searchParams, body: <T,>() => readJson<T>(req) };
        return withHeaders(await route.handler(c));
      }
      if (hit === "method") throw new HttpError(405, "method_not_allowed", `${req.method} is not allowed here`);
      if (req.method === "GET" || req.method === "HEAD") {
        const app = serveApp(d, rawPath, req.method === "HEAD");
        if (app) return withHeaders(app);
      }
      throw new HttpError(404, "not_found", "no such route");
    } catch (e) {
      const err = toHttpError(e);
      if (err.status >= 500) log(`${req.method} ${rawPath}: ${err.message}`);
      return withHeaders(errorResponse(err));
    }
  };

  let server: ReturnType<typeof Bun.serve> | null = null;
  let port = wantedPort;
  for (let attempt = 0; attempt < 50 && !server; attempt++) {
    try {
      server = Bun.serve({ hostname: "127.0.0.1", port: wantedPort + attempt, fetch: handle, maxRequestBodySize: 96 * 1024 * 1024 });
      port = server.port!;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE" && !/in use/i.test((e as Error).message)) throw e;
    }
  }
  if (!server) throw new CliError(EXIT.error, `no free port from ${wantedPort} to ${wantedPort + 49}`);

  const queueStatus = (): QueueStatus => {
    let stuck = 0;
    try {
      stuck = readdirSync(join(queueDir(paths), "dead")).filter((n) => n.endsWith(".json")).length;
    } catch {
      /* nothing has been given up on */
    }
    return { retry: listQueue(paths).length, stuck, enrich: holder.worker?.pending() ?? 0 };
  };

  const d: Daemon = {
    paths,
    port,
    startedAt,
    version: VERSION,
    db,
    appDir: opts.appDir === undefined ? resolveAppDir() : opts.appDir,
    enricher: opts.enricher === undefined ? defaultEnricher() : opts.enricher,
    embed: (text) => (stopped ? Promise.resolve(null) : embedServer.embed(text)),
    config,
    token: () => tokens.get(),
    now: () => new Date(),
    emit: (event, data) => emit(paths, event, data),
    log,
    syncIfStale(maxAgeMs = 2000) {
      if (Date.now() - lastSync < maxAgeMs) return;
      lastSync = Date.now();
      try {
        const r = syncCache(db, paths);
        if (r.indexed || r.removed) {
          d.onLibraryChanged();
          d.wakeWorker();
        }
      } catch (e) {
        log(`cache sync failed: ${(e as Error).message}`);
      }
    },
    indexRel(rel) {
      indexOne(db, paths, rel);
    },
    onLibraryChanged() {
      if (stopped) return;
      derivedTimer ??= setTimeout(() => {
        derivedTimer = null;
        try {
          rebuildDerived(d);
        } catch (e) {
          log(`could not rebuild INDEX.md or PATCH.md: ${(e as Error).message}`);
        }
      }, INDEX_DEBOUNCE_MS);
      d.wakeWorker();
    },
    wakeWorker: () => holder.worker?.wake(),
    queueFrames: (rels) => holder.worker?.queue(rels),
    queueStatus,
    idempotency,
  };
  holder.d = d;
  holder.worker = createWorker(d);

  const info: DaemonInfo = { pid: process.pid, port, started_at: new Date(startedAt).toISOString(), version: VERSION, library: paths.library, supervisor: opts.supervisor ?? detectSupervisor() };
  writeFileAtomic(daemonFile(paths), JSON.stringify(info) + "\n");

  const timers: Array<ReturnType<typeof setInterval>> = [];
  if (background) {
    holder.watchers = startWatchers(d, { reconcileMs: opts.reconcileMs });
    if (opts.phoneInbox !== null) holder.phone = startPhoneInbox(d, opts.phoneInbox);
    const { startTimers } = await import("./timers.ts");
    timers.push(...startTimers(d, { retryMs: opts.retryMs }));
    holder.worker.wake();
    // The sentence vectors of the gate's exemplars, so the first design prompt does not pay for them.
    void exemplarVectors(db, d.embed).catch(() => {});
  }

  return {
    d,
    port,
    url: `http://127.0.0.1:${port}`,
    token: d.token(),
    worker: holder.worker,
    async stop() {
      if (stopped) return;
      stopped = true;
      holder.watchers?.stop();
      holder.phone?.stop();
      for (const t of timers) clearInterval(t);
      if (derivedTimer) clearTimeout(derivedTimer);
      holder.worker?.stop();
      embedServer.close();
      await holder.worker?.idle();
      await backfillIdle(d);
      await server!.stop(true);
      try {
        db.close();
      } catch {
        /* already closed */
      }
      const cur = readDaemonInfo(paths);
      if (cur && cur.pid === process.pid) rmSync(daemonFile(paths), { force: true });
    },
  };
}

export { cookieValueFor };
