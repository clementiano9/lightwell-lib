import { basename } from "node:path";
import { CliError, EXIT, type Ctx } from "../ctx.ts";
import type { FM } from "../../core/schema.ts";

export interface Edited {
  file: string;
  id: string;
  fm: FM;
}

// Resolves the frame, applies an owner edit as read-merge-write, then refreshes the cache row.
export async function editByRef(ctx: Ctx, ref: string | undefined, mutate: (fm: FM) => void): Promise<Edited> {
  if (!ref) throw new CliError(EXIT.usage, `${ctx.cmd} needs a uid, an id or a path`);
  const { resolveRef } = await import("../../core/library.ts");
  const { editFrameFile } = await import("../../core/edit.ts");
  const { touchCache } = await import("../../cache/fresh.ts");
  const file = await resolveRef(ctx.paths, ref);
  const fm = editFrameFile(file, mutate);
  const id = basename(file, ".md");
  touchCache(ctx.paths, `frames/${id}.md`);
  return { file, id, fm };
}

export async function printEdited(ctx: Ctx, e: Edited, human: string): Promise<void> {
  if (ctx.json) {
    const { frameJson } = await import("../../core/library.ts");
    ctx.print(frameJson(ctx.paths, e.file, e.fm));
  } else if (!ctx.quiet) ctx.out(human);
}
