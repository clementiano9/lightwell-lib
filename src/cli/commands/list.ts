import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";
import { FRAME_STATES, FRAME_TYPES } from "../../core/schema.ts";

export const spec: FlagSpec = { ledge: "string", strip: "string", type: "string", state: "string", limit: "string", cursor: "string" };

const LEDGES = ["fresh", "pinned", "deep"];

function oneOf(v: string | undefined, allowed: readonly string[], name: string): string | undefined {
  if (v !== undefined && !allowed.includes(v)) throw new CliError(EXIT.usage, `--${name} must be one of ${allowed.join(", ")}`);
  return v;
}

export default async function list(ctx: Ctx): Promise<number> {
  const ledge = oneOf(ctx.str("ledge"), LEDGES, "ledge");
  const type = oneOf(ctx.str("type"), FRAME_TYPES, "type");
  const state = oneOf(ctx.str("state"), FRAME_STATES, "state");
  const strip = ctx.str("strip");
  const limitRaw = ctx.str("limit");
  const limit = limitRaw === undefined ? 50 : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1) throw new CliError(EXIT.usage, "--limit must be a positive integer");

  const where: string[] = [];
  const args: string[] = [];
  if (ledge === "fresh") where.push("state IN ('latent', 'developing')");
  if (ledge === "deep") where.push("state = 'fixed'");
  if (ledge === "pinned") {
    where.push("EXISTS (SELECT 1 FROM json_each(frames.strips) j JOIN strips s ON s.slug = j.value WHERE s.pinned = 1)");
  }
  if (strip) {
    where.push("EXISTS (SELECT 1 FROM json_each(frames.strips) WHERE value = ?)");
    args.push(strip);
  }
  if (type) {
    where.push("type = ?");
    args.push(type);
  }
  if (state) {
    where.push("state = ?");
    args.push(state);
  }
  const cursor = ctx.str("cursor");
  if (cursor) {
    const [at, uid] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
    if (!at || !uid) throw new CliError(EXIT.usage, "--cursor is not a cursor returned by list");
    where.push("(captured_at < ? OR (captured_at = ? AND uid < ?))");
    args.push(at, at, uid);
  }

  const { openFresh } = await import("../../cache/fresh.ts");
  const { readFrameFile } = await import("../../core/frame.ts");
  const { frameJson } = await import("../../core/library.ts");
  const { join } = await import("node:path");
  const { db } = openFresh(ctx.paths);
  try {
    const rows = db
      .query(
        `SELECT path, captured_at, uid FROM frames ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY captured_at DESC, uid DESC LIMIT ${limit + 1}`,
      )
      .all(...args) as Array<{ path: string; captured_at: string; uid: string }>;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const items: Array<Record<string, unknown>> = [];
    for (const r of page) {
      try {
        const doc = readFrameFile(join(ctx.paths.library, r.path));
        items.push(frameJson(ctx.paths, r.path, doc.fm));
      } catch {
        /* removed or broken since the cache was read */
      }
    }
    const last = page[page.length - 1];
    const next = more && last ? Buffer.from(`${last.captured_at}|${last.uid}`).toString("base64url") : null;
    if (ctx.json) ctx.print({ items, next });
    else {
      for (const it of items) ctx.out(`${String(it.captured_at).slice(0, 10)}  ${it.state}  ${it.type}  ${it.title}  ${it.id}`);
      if (next) ctx.err(`more: --cursor ${next}`);
    }
    return EXIT.ok;
  } finally {
    db.close();
  }
}
