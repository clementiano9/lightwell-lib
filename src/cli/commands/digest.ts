import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { for: "string", harness: "string", max: "string", save: "bool" };

interface Reply {
  gated: boolean;
  text: string;
  sheet_id: string | null;
  frames: unknown[];
  chars: number;
}

// Asks the daemon first (it keeps the cache warm), and answers from the cache and the files when it is down.
export default async function digest(ctx: Ctx): Promise<number> {
  const prompt = ctx.str("for");
  if (!prompt || !prompt.trim()) throw new CliError(EXIT.usage, 'usage: taste digest --for "<task>" [--harness h] [--max n] [--save]');
  const { HARNESSES } = await import("../../core/sheets.ts");
  const harness = (ctx.str("harness") ?? "cli") as (typeof HARNESSES)[number];
  if (!(HARNESSES as readonly string[]).includes(harness)) throw new CliError(EXIT.usage, `--harness must be one of ${HARNESSES.join(", ")}`);
  const maxRaw = ctx.str("max");
  const max = maxRaw === undefined ? undefined : Number(maxRaw);
  if (max !== undefined && (!Number.isInteger(max) || max < 3 || max > 7)) throw new CliError(EXIT.usage, "--max must be a whole number from 3 to 7");
  const save = ctx.bool("save");

  let reply: Reply | null = null;
  if (!ctx.noDaemon) {
    try {
      const { daemonRequest } = await import("../../daemon/client.ts");
      const r = await daemonRequest<Reply>(ctx.paths, "POST", "/api/digest", { prompt, harness, event: "manual", cwd: process.cwd(), max, gate: false, save }, { timeoutMs: 3000 });
      if (r.status === 200) reply = r.body;
    } catch {
      /* the daemon is down or slow: answer directly */
    }
  }
  if (!reply) {
    const { openFresh } = await import("../../cache/fresh.ts");
    const { loadConfig } = await import("../../core/config.ts");
    const { buildDigest } = await import("../../digest/sheet.ts");
    const { db } = openFresh(ctx.paths);
    try {
      const r = await buildDigest(db, ctx.paths, loadConfig(ctx.paths).config, { prompt, harness, event: "manual", cwd: process.cwd(), max, gate: false, save });
      reply = { gated: r.gated, text: r.text, sheet_id: r.sheet_id, frames: r.frames, chars: r.chars };
    } finally {
      db.close();
    }
  }

  if (ctx.json) ctx.print(reply);
  else if (reply.text) ctx.out(reply.text);
  else ctx.err("nothing to hand over: the library has no frames yet");
  return EXIT.ok;
}
