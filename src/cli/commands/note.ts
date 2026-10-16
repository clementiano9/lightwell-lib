import { CliError, EXIT, type Ctx } from "../ctx.ts";
import { editByRef, printEdited } from "./_edit.ts";

export default async function note(ctx: Ctx): Promise<number> {
  const [ref, ...words] = ctx.args;
  if (!ref) throw new CliError(EXIT.usage, "note needs a uid, an id or a path, then the text");
  const { setNote } = await import("../../core/edit.ts");
  if (words.length === 0) {
    const { resolveRef } = await import("../../core/library.ts");
    const { readFrameFile } = await import("../../core/frame.ts");
    const doc = readFrameFile(await resolveRef(ctx.paths, ref));
    if (ctx.json) ctx.print({ note: doc.fm.note ?? null });
    else if (doc.fm.note) ctx.out(String(doc.fm.note));
    return EXIT.ok;
  }
  const e = await editByRef(ctx, ref, (fm) => setNote(fm, words.join(" ")));
  await printEdited(ctx, e, e.fm.note ? `noted ${e.id}` : `cleared the note on ${e.id}`);
  return EXIT.ok;
}
