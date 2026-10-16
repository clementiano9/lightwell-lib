import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";
import { FRAME_TYPES, type FrameType } from "../../core/schema.ts";

export const spec: FlagSpec = { limit: "string", type: "string", warm: "bool", cool: "bool", temp: "string", bright: "string", like: "string" };

function unit(v: string | undefined, name: string): number | null {
  if (v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new CliError(EXIT.usage, `--${name} must be a number between 0 and 1`);
  return n;
}

// A search must answer within its budget (PRD 11: p95 150 ms). The deadline counts from process start and leaves room
// for ranking and output after it; a helper that is not back by then is left out and the search ranks without it.
const SEMANTIC_DEADLINE_MS = Number(process.env.TASTE_SEMANTIC_DEADLINE_MS) > 0 ? Number(process.env.TASTE_SEMANTIC_DEADLINE_MS) : 100;

export default async function search(ctx: Ctx): Promise<number> {
  const like = ctx.str("like");
  if (like !== undefined) return searchLike(ctx, like);
  const query = ctx.args.join(" ").trim();
  if (!query) throw new CliError(EXIT.usage, 'search needs a query, e.g. taste search "grainy dusk warm"');
  const type = ctx.str("type");
  if (type !== undefined && !(FRAME_TYPES as readonly string[]).includes(type)) {
    throw new CliError(EXIT.usage, `--type must be one of ${FRAME_TYPES.join(", ")}`);
  }
  const limitRaw = ctx.str("limit");
  const limit = limitRaw === undefined ? 20 : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1) throw new CliError(EXIT.usage, "--limit must be a positive integer");

  const { embeddingText, needsEmbedding, parseQuery } = await import("../../search/query.ts");
  const { startEmbedding } = await import("../../search/vectors.ts");
  const { openDb } = await import("../../cache/db.ts");
  const parsed = parseQuery(query);
  const db = openDb(ctx.paths);
  try {
    // The helper embeds the query while the modules load and the cache catches up with the files on disk.
    const queryVec = needsEmbedding(parsed) ? startEmbedding(db, embeddingText(parsed)) : null;
    const [{ syncCache }, { search: rankSearch }] = await Promise.all([import("../../cache/indexer.ts"), import("../../search/rank.ts")]);
    syncCache(db, ctx.paths);
    const results = await rankSearch(db, ctx.paths, parsed, {
      queryVec,
      semanticDeadline: SEMANTIC_DEADLINE_MS,
      limit,
      type: (type as FrameType | undefined) ?? null,
      warm: ctx.bool("warm"),
      cool: ctx.bool("cool"),
      temp: unit(ctx.str("temp"), "temp"),
      bright: unit(ctx.str("bright"), "bright"),
    });
    return show(ctx, results);
  } finally {
    db.close();
  }
}

function show(ctx: Ctx, results: Array<{ title: string; type: string; mood: string[]; why: string; path: string }>): number {
  if (ctx.json) ctx.print({ results });
  else if (!results.length) ctx.out("nothing matched");
  else results.forEach((r, i) => ctx.out(`${i + 1}. ${r.title} | ${r.type} | ${r.mood.join(", ")} | ${r.why} | ${r.path}`));
  return EXIT.ok;
}

// Nearest look-alikes by image feature print. The frame must have been enriched on this Mac.
async function searchLike(ctx: Ctx, ref: string): Promise<number> {
  const limitRaw = ctx.str("limit");
  const limit = limitRaw === undefined ? 20 : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1) throw new CliError(EXIT.usage, "--limit must be a positive integer");
  const { resolveRef } = await import("../../core/library.ts");
  const { readFrameFile } = await import("../../core/frame.ts");
  const { openFresh } = await import("../../cache/fresh.ts");
  const { likeFrames } = await import("../../search/rank.ts");
  const { hasVector } = await import("../../search/vectors.ts");
  const uid = String(readFrameFile(await resolveRef(ctx.paths, ref)).fm.uid);
  const { db } = openFresh(ctx.paths);
  try {
    if (!hasVector(db, uid, "image")) throw new CliError(EXIT.toolMissing, "that frame has no image feature print yet; run `taste enrich --uid <uid>` first");
    return show(ctx, likeFrames(db, ctx.paths, uid, limit));
  } finally {
    db.close();
  }
}
