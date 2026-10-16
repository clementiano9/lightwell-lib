import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { drain: "bool", uid: "string", stage: "string", missing: "bool", limit: "string" };

const brief = (r: { uid: string; id: string; type: string; state: string; done: boolean; ms: number; stages: Record<string, string> }) => ({
  uid: r.uid,
  id: r.id,
  type: r.type,
  state: r.state,
  done: r.done,
  ms: r.ms,
  stages: r.stages,
});

export default async function enrich(ctx: Ctx): Promise<number> {
  const ref = ctx.str("uid") ?? ctx.args[0];
  const stages = ctx.str("stage")?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!ref && !ctx.bool("drain")) throw new CliError(EXIT.usage, "enrich needs --uid <uid|id|path> or --drain");

  const { enrichFrame, STAGES } = await import("../../enrich/pipeline.ts");
  for (const s of stages ?? []) if (!STAGES.some((x) => x.name === s)) throw new CliError(EXIT.usage, `unknown stage '${s}'`);

  if (ref) {
    const { resolveRef } = await import("../../core/library.ts");
    const file = await resolveRef(ctx.paths, ref);
    const r = await enrichFrame(ctx.paths, file, { force: stages, retryErrors: true, retrySkips: true });
    if (ctx.json) ctx.print({ ...brief(r), ran: r.ran, attempts: r.attempts, net: r.net });
    else {
      ctx.out(`${r.state}  ${r.id}  ${r.ms} ms`);
      for (const [k, v] of Object.entries(r.stages)) ctx.out(`  ${k}: ${v}`);
    }
    return Object.values(r.stages).some((v) => v.startsWith("error:")) ? EXIT.partial : EXIT.ok;
  }

  const limitRaw = ctx.str("limit");
  const limit = limitRaw === undefined ? undefined : Number(limitRaw);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new CliError(EXIT.usage, "--limit must be a positive integer");
  const { drain } = await import("../../enrich/queue.ts");
  const d = await drain(ctx.paths, { mode: ctx.bool("missing") ? "missing" : "normal", limit });
  if (ctx.json) {
    const { items, ...rest } = d;
    ctx.print({ ...rest, items: items.map(brief) });
  } else if (!ctx.quiet) {
    ctx.out(`enriched ${d.processed} (${d.fixed} fixed, ${d.developing} developing, ${d.failed} failed) in ${d.ms} ms`);
    for (const e of d.errors) ctx.err(`error: ${e.file}: ${e.error}`);
  }
  return d.errors.length || d.failed ? EXIT.partial : EXIT.ok;
}
