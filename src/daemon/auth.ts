import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tokenPath, type Paths } from "../core/paths.ts";

const MUTATING = new Set(["POST", "PATCH", "PUT", "DELETE"]);

function writeTokenFile(file: string, token: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, token, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

export function newToken(): string {
  return randomBytes(32).toString("hex");
}

// Creates the per-install token (mode 600) on first use.
export function ensureToken(paths: Paths): string {
  const file = tokenPath(paths);
  try {
    const t = readFileSync(file, "utf8").trim();
    if (/^[0-9a-f]{64}$/.test(t)) {
      if ((statSync(file).mode & 0o777) !== 0o600) chmodSync(file, 0o600);
      return t;
    }
  } catch {
    /* no token yet */
  }
  const token = newToken();
  writeTokenFile(file, token);
  return token;
}

export function rotateToken(paths: Paths): string {
  const token = newToken();
  writeTokenFile(tokenPath(paths), token);
  return token;
}

export function readToken(paths: Paths): string | null {
  try {
    const t = readFileSync(tokenPath(paths), "utf8").trim();
    return /^[0-9a-f]{64}$/.test(t) ? t : null;
  } catch {
    return null;
  }
}

// Re-reads the token file when it changes, so `taste daemon rotate-token` takes effect without a restart.
export class TokenStore {
  private token = "";
  private sig = "";
  constructor(private paths: Paths) {
    this.get();
  }
  get(): string {
    const file = tokenPath(this.paths);
    try {
      const st = statSync(file);
      const sig = `${st.mtimeMs}:${st.size}`;
      if (sig !== this.sig) {
        this.token = ensureToken(this.paths);
        this.sig = `${statSync(file).mtimeMs}:${statSync(file).size}`;
      }
    } catch {
      this.token = ensureToken(this.paths);
      this.sig = "";
    }
    return this.token;
  }
}

export const cookieValueFor = (token: string): string => createHash("sha256").update(`lightwell-cookie:${token}`).digest("hex");

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function allowedHosts(port: number): string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`];
}

export function allowedOrigins(port: number): string[] {
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
}

export function isMutating(method: string): boolean {
  return MUTATING.has(method.toUpperCase());
}

export type Verdict = { ok: true } | { ok: false; status: 401 | 403 | 421; error: string; message: string };

function cookieOf(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

// Order matters: Host first (DNS rebinding), then identity, then the CSRF rules for anything that changes state.
export function checkRequest(req: Request, opts: { port: number; token: string; publicRoute: boolean }): Verdict {
  const host = (req.headers.get("host") ?? "").toLowerCase();
  if (!allowedHosts(opts.port).includes(host)) {
    return { ok: false, status: 421, error: "bad_host", message: "unexpected Host header" };
  }
  if (!opts.publicRoute) {
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    const cookie = cookieOf(req, "lw");
    const ok = (bearer !== undefined && safeEqual(bearer, opts.token)) || (cookie !== null && safeEqual(cookie, cookieValueFor(opts.token)));
    if (!ok) return { ok: false, status: 401, error: "unauthorized", message: "missing or wrong token; run `taste open`" };
    if (isMutating(req.method)) {
      if (req.headers.get("x-lightwell") !== "1") {
        return { ok: false, status: 403, error: "csrf", message: "mutating requests need the X-Lightwell: 1 header" };
      }
      const origin = req.headers.get("origin");
      if (origin !== null && !allowedOrigins(opts.port).includes(origin.toLowerCase())) {
        return { ok: false, status: 403, error: "bad_origin", message: "cross-origin request refused" };
      }
      if (req.headers.get("sec-fetch-site") === "cross-site") {
        return { ok: false, status: 403, error: "bad_origin", message: "cross-site request refused" };
      }
    }
  }
  return { ok: true };
}
