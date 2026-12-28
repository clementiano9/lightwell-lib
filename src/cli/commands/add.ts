import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";
import type { Database } from "bun:sqlite";
import { loadConfig } from "../../core/config.ts";
import { ingest, parseVia, sniffImageExt, type IngestInput, type IngestResult } from "../../core/ingest.ts";
import { KEPT_LABEL } from "../../core/labels.ts";
import { ALREADY_KEPT_LABEL, type Mark } from "../../core/mark.ts";
import { frameRel } from "../../core/library.ts";
import { movesOriginal, trashOriginal } from "../../core/originals.ts";

export const spec: FlagSpec = { text: "string", note: "string", for: "string", title: "string", via: "string", wait: "bool", app: "string", context: "string", "no-thumb": "bool" };

async function inputFor(arg: string, base: Omit<IngestInput, "kind">): Promise<IngestInput> {
  if (arg === "-") {
    const bytes = new Uint8Array(await Bun.stdin.arrayBuffer());
    if (bytes.length === 0) throw new CliError(EXIT.usage, "nothing to keep: stdin is empty");
    const ext = sniffImageExt(bytes);
    if (ext) return { ...base, kind: "file", bytes, ext };
    return { ...base, kind: "text", text: new TextDecoder().decode(bytes) };
  }
  if (/^https?:\/\//i.test(arg)) return { ...base, kind: "url", url: arg };
  return { ...base, kind: "file", path: arg };
}

async function openCache(ctx: Ctx): Promise<Database | null> {
  try {
    // A broken cache never blocks a capture; it is rebuilt by the next reindex.
    return (await import("../../cache/db.ts")).openDb(ctx.paths);
  } catch {
    return null;
  }
}

export default async function add(ctx: Ctx): Promise<number> {
  const text = ctx.str("text");
  const base = {
    title: ctx.str("title"),
    note: ctx.str("note"),
    for: ctx.str("for"),
    via: parseVia(ctx.str("via")),
    source: { app: ctx.str("app"), context: ctx.str("context") },
  };
  const inputs: IngestInput[] = [];
  if (text !== undefined) {
    if (ctx.args.length) throw new CliError(EXIT.usage, "--text cannot be combined with paths or URLs");
    inputs.push({ ...base, kind: "text", text });
  } else {
    if (!ctx.args.length) throw new CliError(EXIT.usage, "add needs a URL, a path, - for stdin, or --text");
    for (const a of ctx.args) inputs.push(await inputFor(a, base));
  }

  const results: IngestResult[] = [];
  const moveOriginals = movesOriginal(base.via) && loadConfig(ctx.paths).config.capture.trash_original;
  const failed: { source: string | null; queued: boolean }[] = [];
  let firstError: CliError | null = null;
  let db: Database | null | undefined;
  for (const input of inputs) {
    try {
      const r = ingest(ctx.paths, input);
      results.push(r);
      if (!r.duplicate) {
        db ??= await openCache(ctx);
        if (db) (await import("../../cache/indexer.ts")).indexOne(db, ctx.paths, frameRel(r.id));
        if (ctx.bool("wait")) {
          try {
            const { enrichFrame } = await import("../../enrich/pipeline.ts");
            const done = await enrichFrame(ctx.paths, r.path, { db: db ?? undefined, retryErrors: true });
            r.state = done.state;
          } catch (e) {
            ctx.err(`kept, but enrichment stopped: ${(e as Error).message}`);
          }
        }
      }
      if (moveOriginals && input.kind === "file" && input.path) {
        const t = await trashOriginal(ctx.paths, r, input.path);
        if (!t.trashed) ctx.err(`kept, but the original stayed where it was: ${t.reason}`);
      }
    } catch (e) {
      const err = e instanceof CliError ? e : new CliError(EXIT.error, (e as Error).message);
      firstError ??= err;
      const { enqueue, isRetryable } = await import("../../core/queue.ts");
      let queued = false;
      if (isRetryable(e)) {
        try {
          enqueue(ctx.paths, input, err.message);
          queued = true;
        } catch {
          /* the state folder is unusable too, so the capture is reported as lost */
        }
      }
      failed.push({ source: input.path ?? input.url ?? null, queued });
      ctx.err(queued ? `not kept, retrying (${err.message})` : `not kept: ${err.message}`);
    }
  }
  if (db && ctx.bool("wait") && results.some((r) => !r.duplicate)) {
    try {
      (await import("../../core/derived.ts")).writeDerived(db, ctx.paths);
    } catch {
      /* the next reindex writes them */
    }
  }
  db?.close();

  const { buildMark } = await import("../../core/mark.ts");
  // A client that draws its own thumbnail passes --no-thumb and does not wait for sips.
  const markFor = (r: IngestResult): Mark => (ctx.bool("no-thumb") ? { label: r.duplicate ? ALREADY_KEPT_LABEL : KEPT_LABEL, ledge: "fresh", thumb_data_url: null } : buildMark(ctx.paths, r));
  const shape = (r: IngestResult) => ({
    uid: r.uid,
    id: r.id,
    path: r.path,
    state: r.state,
    type: r.type,
    title: r.title,
    duplicate: r.duplicate,
    mark: markFor(r),
  });
  if (ctx.json) {
    if (inputs.length === 1) {
      if (results[0]) ctx.print(shape(results[0]));
    } else ctx.print({ items: results.map(shape), failed });
  } else if (!ctx.quiet) {
    for (const r of results) ctx.out(`${r.duplicate ? "already kept" : KEPT_LABEL}  ${r.id}  ${r.path}`);
  }
  if (failed.length === 0) return EXIT.ok;
  if (results.length > 0) return EXIT.partial;
  return firstError!.code;
}
