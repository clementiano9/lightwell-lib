import type { Database } from "bun:sqlite";
import { CliError, EXIT } from "./errors.ts";
import { FRAME_STATES, FRAME_TYPES } from "./schema.ts";

export const LEDGES = ["fresh", "pinned", "deep"] as const;
export type Ledge = (typeof LEDGES)[number];

export interface BrowseOptions {
  ledges?: readonly string[];
  strip?: string;
  type?: string;
  state?: string;
  cursor?: string;
  limit?: number;
}

export interface BrowseRow {
  uid: string;
  path: string;
  captured_at: string;
}

const LEDGE_SQL: Record<Ledge, string> = {
  fresh: "state IN ('latent', 'developing')",
  deep: "state = 'fixed'",
  pinned: "EXISTS (SELECT 1 FROM json_each(frames.strips) j JOIN strips s ON s.slug = j.value WHERE s.pinned = 1)",
};

export const encodeCursor = (r: BrowseRow): string => Buffer.from(`${r.captured_at}|${r.uid}`).toString("base64url");

// Same ordering and cursor as `taste list`: newest first, no totals.
export function browseFrames(db: Database, opts: BrowseOptions): { rows: BrowseRow[]; next: string | null } {
  const bad = (m: string) => new CliError(EXIT.usage, m);
  const where: string[] = [];
  const args: string[] = [];
  const ledges = opts.ledges ?? [];
  for (const l of ledges) if (!(LEDGES as readonly string[]).includes(l)) throw bad(`ledge must be one of ${LEDGES.join(", ")}`);
  if (ledges.length) where.push("(" + ledges.map((l) => LEDGE_SQL[l as Ledge]).join(" OR ") + ")");
  if (opts.strip) {
    where.push("EXISTS (SELECT 1 FROM json_each(frames.strips) WHERE value = ?)");
    args.push(opts.strip);
  }
  if (opts.type) {
    if (!(FRAME_TYPES as readonly string[]).includes(opts.type)) throw bad(`type must be one of ${FRAME_TYPES.join(", ")}`);
    where.push("type = ?");
    args.push(opts.type);
  }
  if (opts.state) {
    if (!(FRAME_STATES as readonly string[]).includes(opts.state)) throw bad(`state must be one of ${FRAME_STATES.join(", ")}`);
    where.push("state = ?");
    args.push(opts.state);
  }
  if (opts.cursor) {
    const [at, uid] = Buffer.from(opts.cursor, "base64url").toString("utf8").split("|");
    if (!at || !uid) throw bad("cursor is not one returned by this API");
    where.push("(captured_at < ? OR (captured_at = ? AND uid < ?))");
    args.push(at, at, uid);
  }
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 100));
  const rows = db
    .query(`SELECT path, captured_at, uid FROM frames ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY captured_at DESC, uid DESC LIMIT ${limit + 1}`)
    .all(...args) as BrowseRow[];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { rows: page, next: rows.length > limit && last ? encodeCursor(last) : null };
}
