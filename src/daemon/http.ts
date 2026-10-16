import { CliError, EXIT } from "../core/errors.ts";
import type { Daemon } from "./context.ts";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

export const fail = (status: number, code: string, message: string): never => {
  throw new HttpError(status, code, message);
};

export interface RouteCtx {
  d: Daemon;
  req: Request;
  url: URL;
  rawPath: string;
  params: Record<string, string>;
  query: URLSearchParams;
  body<T = Record<string, unknown>>(): Promise<T>;
}

export type Handler = (c: RouteCtx) => Promise<Response> | Response;

export interface Route {
  method: string;
  pattern: string;
  handler: Handler;
  // Reachable without a token (health and the cookie hand-off only).
  open?: boolean;
}

const STATUS_FOR_EXIT: Record<number, number> = {
  [EXIT.usage]: 400,
  [EXIT.notFound]: 404,
  [EXIT.conflict]: 409,
  [EXIT.invalid]: 422,
  [EXIT.toolMissing]: 501,
  [EXIT.daemonDown]: 503,
};

export function toHttpError(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  if (e instanceof CliError) {
    const status = STATUS_FOR_EXIT[e.code] ?? 500;
    return new HttpError(status, status === 400 ? "bad_request" : status === 404 ? "not_found" : status === 409 ? "conflict" : "error", e.message);
  }
  return new HttpError(500, "internal", (e as Error).message ?? "internal error");
}

export const errorResponse = (e: HttpError): Response => json({ error: e.code, message: e.message }, e.status);

export const MAX_JSON_BYTES = 64 * 1024 * 1024;

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  const type = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) throw new HttpError(415, "unsupported_media_type", "send Content-Type: application/json");
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_JSON_BYTES) throw new HttpError(413, "too_large", "body is too large");
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new HttpError(413, "too_large", "body is too large");
  try {
    const v: unknown = text.trim() === "" ? {} : JSON.parse(text);
    return v as T;
  } catch {
    throw new HttpError(400, "bad_json", "body is not valid JSON");
  }
}

export function intParam(v: string | null, name: string, def: number, min: number, max: number): number {
  if (v === null || v === "") return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) throw new HttpError(400, "bad_request", `${name} must be an integer of at least ${min}`);
  return Math.min(n, max);
}

export function unit(v: string | null, name: string): number | null {
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new HttpError(400, "bad_request", `${name} must be a number between 0 and 1`);
  return n;
}
