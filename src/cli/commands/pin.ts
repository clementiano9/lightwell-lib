import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { order: "string", off: "bool" };

export default async function pin(ctx: Ctx): Promise<number> {
  const name = ctx.args[0];
  if (!name) throw new CliError(EXIT.usage, "usage: taste pin <strip> [--order n] [--off]");
  const orderRaw = ctx.str("order");
  const order = orderRaw === undefined ? undefined : Number(orderRaw);
  if (order !== undefined && !Number.isInteger(order)) throw new CliError(EXIT.usage, "--order must be an integer");
  const { pinStrip, stripSlug } = await import("../../core/edit.ts");
  const slug = stripSlug(name);
  const fm = pinStrip(ctx.paths, slug, { order, off: ctx.bool("off") });
  const { openDb } = await import("../../cache/db.ts");
  const { syncCache } = await import("../../cache/indexer.ts");
  try {
    const db = openDb(ctx.paths);
    syncCache(db, ctx.paths);
    db.close();
  } catch {
    /* repaired by the next sync */
  }
  if (ctx.json) ctx.print({ slug, pinned: fm.pinned, order: fm.order });
  else if (!ctx.quiet) ctx.out(fm.pinned ? `pinned ${slug} (order ${fm.order})` : `unpinned ${slug}`);
  return EXIT.ok;
}
