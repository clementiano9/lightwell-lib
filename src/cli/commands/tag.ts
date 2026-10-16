import { CliError, EXIT, type Ctx } from "../ctx.ts";
import { editByRef, printEdited } from "./_edit.ts";

export default async function tag(ctx: Ctx): Promise<number> {
  const [ref, ...rest] = ctx.args;
  if (!ref || rest.length === 0) throw new CliError(EXIT.usage, "usage: taste tag <uid> +tag -tag");
  const ops = rest.map((a) => {
    if (a.length < 2 || (a[0] !== "+" && a[0] !== "-")) throw new CliError(EXIT.usage, `'${a}' must start with + (add) or - (remove)`);
    return { op: a[0] === "+" ? ("add" as const) : ("remove" as const), tag: a.slice(1) };
  });
  const { applyTagOps } = await import("../../core/edit.ts");
  const e = await editByRef(ctx, ref, (fm) => applyTagOps(fm, ops));
  await printEdited(ctx, e, `tags on ${e.id}: ${(e.fm.tags ?? []).join(", ") || "none"}`);
  return EXIT.ok;
}
