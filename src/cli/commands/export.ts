import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { out: "string", strip: "string", html: "bool" };

export default async function exportCmd(ctx: Ctx): Promise<number> {
  if (ctx.bool("html")) {
    const strip = ctx.str("strip");
    if (!strip) throw new CliError(EXIT.usage, "export --html needs --strip <group>");
    const { exportStripPage } = await import("../../core/export-html.ts");
    const r = exportStripPage(ctx.paths, { strip, out: ctx.str("out") });
    if (ctx.json) ctx.print(r);
    else if (!ctx.quiet) ctx.out(`made a page of ${r.frames} frames (${r.files} files) in ${r.out}`);
    return EXIT.ok;
  }
  const { exportLibrary } = await import("../../core/export.ts");
  const r = exportLibrary(ctx.paths, { out: ctx.str("out"), strip: ctx.str("strip") });
  if (ctx.json) ctx.print(r);
  else if (!ctx.quiet) ctx.out(`exported ${r.frames} frames (${r.files} files) to ${r.out}`);
  return EXIT.ok;
}
