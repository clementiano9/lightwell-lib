import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { body: "bool" };

export default async function get(ctx: Ctx): Promise<number> {
  const ref = ctx.args[0];
  if (!ref) throw new CliError(EXIT.usage, "get needs a uid, an id or a path");
  const { resolveRef, frameJson } = await import("../../core/library.ts");
  const { readFrameFile } = await import("../../core/frame.ts");
  const { validateFrame, formatIssues } = await import("../../core/schema.ts");
  const file = await resolveRef(ctx.paths, ref);

  let doc;
  try {
    doc = readFrameFile(file);
  } catch (e) {
    throw new CliError(EXIT.invalid, `${file}: ${(e as Error).message}`);
  }
  const issues = validateFrame(doc.fm);
  if (issues.length) ctx.err(`warning: ${file} does not match the frame schema: ${formatIssues(issues)}`);

  if (ctx.json) {
    ctx.print(frameJson(ctx.paths, file, doc.fm, ctx.bool("body") ? doc.body : undefined));
    return EXIT.ok;
  }
  if (ctx.bool("body")) {
    ctx.out(doc.body.replace(/\n$/, ""));
    return EXIT.ok;
  }
  const fm = doc.fm;
  const line = (k: string, v: unknown) => {
    if (v === undefined || v === null || (Array.isArray(v) && v.length === 0)) return;
    ctx.out(`${k}: ${Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  };
  ctx.out(String(fm.title));
  line("id", file.slice(file.lastIndexOf("/") + 1).replace(/\.md$/, ""));
  line("uid", fm.uid);
  line("type", fm.type);
  line("state", fm.state);
  line("captured", fm.captured_at);
  line("path", file);
  line("note", fm.note);
  line("for", fm.for);
  line("palette", fm.palette);
  line("mood", fm.mood);
  line("tags", fm.tags);
  line("strips", fm.strips);
  line("source", fm.source?.url);
  return EXIT.ok;
}
