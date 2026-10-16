import { CliError, EXIT, type Ctx } from "../ctx.ts";
import { editByRef, printEdited } from "./_edit.ts";

export default async function strip(ctx: Ctx): Promise<number> {
  const [ref, ...rest] = ctx.args;
  if (!ref || rest.length === 0) throw new CliError(EXIT.usage, "usage: taste strip <uid> +strip -strip");
  const { applyStripOps, ensureStrip, stripSlug } = await import("../../core/edit.ts");
  const ops = rest.map((a) => {
    if (a.length < 2 || (a[0] !== "+" && a[0] !== "-")) throw new CliError(EXIT.usage, `'${a}' must start with + (add) or - (remove)`);
    const name = a.slice(1);
    return { op: a[0] === "+" ? ("add" as const) : ("remove" as const), slug: stripSlug(name), name };
  });
  const e = await editByRef(ctx, ref, (fm) => applyStripOps(fm, ops));
  for (const o of ops) if (o.op === "add") ensureStrip(ctx.paths, o.slug, o.name);
  const { touchCache } = await import("../../cache/fresh.ts");
  touchCache(ctx.paths, `frames/${e.id}.md`);
  await printEdited(ctx, e, `strips on ${e.id}: ${(e.fm.strips ?? []).join(", ") || "none"}`);
  return EXIT.ok;
}
