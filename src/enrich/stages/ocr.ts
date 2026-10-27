import { CAPS, capText } from "../body.ts";
import { Skip, pixelSource, visionSources, type StageDef } from "../context.ts";
import { json, runTool } from "../tools.ts";

interface OcrLine {
  text: string;
  conf: number;
  box: [number, number, number, number];
}

const MIN_CONF = 0.3;
const BIG_TYPE_HEIGHT = 0.06;
const PER_CALL_MS = 10_000;
const MAX_SOURCES = 7; // thumb plus up to 6 scene keyframes (PRD 5.10 stage 2)

// PRD 5.10: a short line taller than 6% of the image is large type; a lone one-word line is a wordmark. Run per source
// image: a wordmark needs exactly one big line in that frame, so merging lines across frames first would hide it.
export function bigType(lines: readonly OcrLine[]): { large: boolean; wordmark: boolean } {
  const big = lines.filter((l) => l.box[3] >= BIG_TYPE_HEIGHT && l.text.trim().split(/\s+/).length <= 3);
  return { large: big.length > 0, wordmark: big.length === 1 && big[0]!.text.trim().split(/\s+/).length === 1 };
}

export const ocr: StageDef = {
  name: "ocr",
  // One source normally finishes well under PER_CALL_MS; this covers the worst case of MAX_SOURCES sequential calls.
  timeoutMs: PER_CALL_MS * MAX_SOURCES + 10_000,
  uses: ["thumb"],
  async run(ctx) {
    const sources = visionSources(ctx, pixelSource(ctx));
    if (!sources.length) throw new Skip("no-image");
    const seen = new Set<string>();
    const lines: OcrLine[] = [];
    let large = false;
    let wordmark = false;
    let ok = 0;
    let lastFail: { code: number; timedOut: boolean } | null = null;
    for (const src of sources) {
      const r = await runTool("lightwell-vision", ["ocr", src], { timeoutMs: PER_CALL_MS, env: ctx.env });
      if (r.code === 5) throw new Skip("vision-unavailable");
      if (r.code !== 0) {
        lastFail = { code: r.code, timedOut: r.timedOut };
        continue; // one keyframe failing (e.g. a slow scene decode) should not cost the rest of the clip
      }
      ok++;
      const out = json<{ text: string; lines: OcrLine[] }>(r);
      const frameLines = (out.lines ?? []).filter((l) => l.conf >= MIN_CONF && l.text.trim() !== "");
      const t = bigType(frameLines);
      large = large || t.large;
      wordmark = wordmark || t.wordmark;
      for (const l of frameLines) {
        const key = l.text.trim().toLowerCase().replace(/\s+/g, " ");
        if (seen.has(key)) continue;
        seen.add(key);
        lines.push(l);
      }
    }
    if (!ok) throw new Error(lastFail?.timedOut ? "timeout" : `vision-exit-${lastFail?.code ?? "unknown"}`);
    const body = capText(lines.map((l) => l.text.trim()).join("\n"), CAPS.text_seen);
    ctx.scratch.ocrText = body;
    ctx.scratch.largeType = large;
    ctx.scratch.wordmark = wordmark;
    return {
      status: "ok",
      body: (p) => {
        p.text_seen = body;
      },
    };
  },
};
