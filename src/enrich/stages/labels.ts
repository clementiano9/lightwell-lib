import { Skip, scenePixels, visionSources, type LabelCandidate, type StageDef } from "../context.ts";
import { json, runTool } from "../tools.ts";

// PRD 5.10 stage 5: keep confidence >= 0.3, max 10. The native classify call keeps a looser 0.02 floor (swift/vision/main.swift)
// so this stage sees the full candidate list and applies the documented bar itself.
const MIN_CONF = 0.3;
const MAX_LABELS = 10;
const PER_CALL_MS = 6_000;
const MAX_SOURCES = 7; // thumb plus up to 6 scene keyframes (PRD 5.10 stage 2)

export const labels: StageDef = {
  name: "labels",
  timeoutMs: PER_CALL_MS * MAX_SOURCES + 10_000,
  uses: ["thumb"],
  async run(ctx) {
    const sources = visionSources(ctx, scenePixels(ctx));
    if (!sources.length) throw new Skip("no-image");
    const best = new Map<string, number>();
    let ok = 0;
    let lastFail: { code: number; timedOut: boolean } | null = null;
    for (const src of sources) {
      const r = await runTool("lightwell-vision", ["classify", src], { timeoutMs: PER_CALL_MS, env: ctx.env });
      if (r.code === 5) throw new Skip("vision-unavailable");
      if (r.code !== 0) {
        lastFail = { code: r.code, timedOut: r.timedOut };
        continue; // one keyframe failing should not cost the labels the rest of the clip found
      }
      ok++;
      const all = json<{ labels: Array<{ label: string; conf: number }> }>(r).labels ?? [];
      for (const l of all) {
        const prev = best.get(l.label);
        if (prev === undefined || l.conf > prev) best.set(l.label, l.conf);
      }
    }
    if (!ok) throw new Error(lastFail?.timedOut ? "timeout" : `vision-exit-${lastFail?.code ?? "unknown"}`);
    const found: LabelCandidate[] = [...best.entries()]
      .filter(([, conf]) => conf >= MIN_CONF)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_LABELS)
      .map(([label, conf]) => ({ label, conf }));
    ctx.scratch.labels = found;
    return { status: "ok" };
  },
};
