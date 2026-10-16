import type { FlagSpec } from "../args.ts";
import type { Ctx } from "../ctx.ts";
import { EXIT } from "../ctx.ts";

export const spec: FlagSpec = {};

interface Metric {
  metric: string;
  event: string;
  value: number | null;
  target: string;
  status: "ok" | "miss" | "no-data";
}

function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Local metrics against the PRD 10 targets, computed from state/events.jsonl. A metric with no events says so.
export default async function stats(ctx: Ctx): Promise<number> {
  const { readEvents } = await import("../../events.ts");
  const events = readEvents(ctx.paths);
  const of = (kind: string) => events.filter((e) => e.e === kind);
  const metrics: Metric[] = [];
  const add = (metric: string, event: string, value: number | null, target: string, ok: (v: number) => boolean) =>
    metrics.push({ metric, event, value, target, status: value === null ? "no-data" : ok(value) ? "ok" : "miss" });

  const netEvents = of("net");
  const netTotal = netEvents.reduce((n, e) => n + (num(e.count) ?? 0), 0);
  const netByStage: Record<string, number> = {};
  for (const e of netEvents) netByStage[String(e.stage)] = (netByStage[String(e.stage)] ?? 0) + (num(e.count) ?? 0);
  add("network calls with cloud off", "net", of("enrich").length ? netTotal : null, "0 for local files", (v) => v === 0);

  const captures = of("capture");
  add("invoke to client return p95 ms", "capture", percentile(captures.map((e) => num(e.ms)).filter((v): v is number => v !== null), 95), "< 1000", (v) => v < 1000);
  const marks = of("mark");
  add("mark latency p95 ms", "mark", percentile(marks.map((e) => num(e.ms)).filter((v): v is number => v !== null), 95), "< 300", (v) => v < 300);
  add("duplicate saves share", "capture", captures.length ? captures.filter((e) => e.duplicate === true).length / captures.length : null, "< 0.01", (v) => v < 0.01);

  const images = of("enrich").filter((e) => e.type === "image" || e.type === "screenshot");
  const imageMs = images.map((e) => num(e.ms)).filter((v): v is number => v !== null);
  add("enrichment median ms per image", "enrich", percentile(imageMs, 50), "< 4000", (v) => v < 4000);

  const digests = of("digest");
  add("sheet size max chars", "digest", digests.length ? Math.max(...digests.map((e) => num(e.chars) ?? 0)) : null, "< 8000", (v) => v < 8000);
  const gated = digests.filter((e) => e.gated === true);
  add("sheet on gated design prompts", "digest", gated.length ? gated.filter((e) => e.injected === true).length / gated.length : null, "> 0.95", (v) => v > 0.95);

  const exports = of("export");
  add("export runs", "export", exports.length ? exports.length : null, ">= 1 in month 1", (v) => v >= 1);

  const enriched = of("enrich");
  const out = {
    events: events.length,
    net_calls_total: netTotal,
    net_by_stage: netByStage,
    enrich: {
      frames: enriched.length,
      median_ms: percentile(enriched.map((e) => num(e.ms)).filter((v): v is number => v !== null), 50),
      p95_ms: percentile(enriched.map((e) => num(e.ms)).filter((v): v is number => v !== null), 95),
    },
    metrics,
  };
  if (ctx.json) ctx.print(out);
  else {
    ctx.out(`events: ${out.events}   network calls: ${netTotal}   frames enriched: ${out.enrich.frames}`);
    for (const m of metrics) ctx.out(`${m.status.padEnd(7)} ${m.metric}: ${m.value === null ? "no data yet" : Math.round(m.value * 1000) / 1000}  (target ${m.target})`);
  }
  return EXIT.ok;
}
