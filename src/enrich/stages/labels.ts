import { Skip, scenePixels, type LabelCandidate, type StageDef } from "../context.ts";
import { json, runTool } from "../tools.ts";

// The classifier is sparse on UI screenshots: most of what it says about them sits under 0.3. Tags decides how many of these to use.
const MIN_CONF = 0.02;
const MAX_LABELS = 12;

export const labels: StageDef = {
  name: "labels",
  timeoutMs: 10_000,
  uses: ["thumb"],
  async run(ctx) {
    const src = scenePixels(ctx);
    if (!src) throw new Skip("no-image");
    const r = await runTool("lightwell-vision", ["classify", src], { timeoutMs: 10_000, env: ctx.env });
    if (r.code === 5) throw new Skip("vision-unavailable");
    if (r.code !== 0) throw new Error(r.timedOut ? "timeout" : `vision-exit-${r.code}`);
    const all = json<{ labels: Array<{ label: string; conf: number }> }>(r).labels ?? [];
    const found: LabelCandidate[] = all
      .filter((l) => l.conf >= MIN_CONF)
      .sort((a, b) => b.conf - a.conf)
      .slice(0, MAX_LABELS)
      .map((l) => ({ label: l.label, conf: l.conf }));
    ctx.scratch.labels = found;
    return { status: "ok" };
  },
};
