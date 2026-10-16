import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";
import { editByRef, printEdited } from "./_edit.ts";

export const spec: FlagSpec = { sheet: "string" };

// `taste feedback <frame> used|not-this [--sheet <id>]`. Every verdict counts toward ranking: one "not this" takes a frame out of
// the digests, two also leave it out of the style guide, the shelf and group fill. With --sheet the verdict is also written into that sheet, one verdict per frame per sheet: choosing the other
// one moves the count instead of adding to it, and repeating the same one changes nothing (the same rule as POST /api/feedback).
export default async function feedback(ctx: Ctx): Promise<number> {
  const [ref, verdictRaw] = ctx.args;
  if (!ref || (verdictRaw !== "used" && verdictRaw !== "not-this")) {
    throw new CliError(EXIT.usage, "usage: taste feedback <uid> used|not-this [--sheet <id>]");
  }
  const verdict = verdictRaw === "used" ? "used" : "not_this";
  const { applyFeedback } = await import("../../core/edit.ts");
  const { readSheet, setSheetVerdict } = await import("../../core/sheets.ts");
  const sheetId = ctx.str("sheet");
  const sheet = sheetId ? readSheet(ctx.paths, sheetId) : null;
  if (sheetId && !sheet) throw new CliError(EXIT.notFound, `no sheet '${sheetId}'`);

  const e = await editByRef(ctx, ref, (fm) => {
    if (sheetId) {
      const uid = String(fm.uid);
      const prior = readSheet(ctx.paths, sheetId)?.meta.feedback?.[uid] ?? null;
      if (prior === verdict) return;
      setSheetVerdict(ctx.paths, sheetId, uid, verdict);
      if (prior) {
        const f = { used: 0, not_this: 0, last: null as string | null, ...(fm.feedback ?? {}) };
        f[prior] = Math.max(0, f[prior] - 1);
        fm.feedback = f;
      }
    }
    applyFeedback(fm, verdict, new Date());
  });
  await printEdited(ctx, e, `${e.id}: used ${e.fm.feedback.used}, not this ${e.fm.feedback.not_this}`);
  return EXIT.ok;
}
