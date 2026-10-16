import { CAPS, capText } from "../body.ts";
import { Skip, pixelSource, type StageDef } from "../context.ts";
import { json, runTool } from "../tools.ts";

interface OcrLine {
  text: string;
  conf: number;
  box: [number, number, number, number];
}

const MIN_CONF = 0.3;
const BIG_TYPE_HEIGHT = 0.06;

// PRD 5.10: a short line taller than 6% of the image is large type; a lone one-word line is a wordmark.
export function bigType(lines: readonly OcrLine[]): { large: boolean; wordmark: boolean } {
  const big = lines.filter((l) => l.box[3] >= BIG_TYPE_HEIGHT && l.text.trim().split(/\s+/).length <= 3);
  return { large: big.length > 0, wordmark: big.length === 1 && big[0]!.text.trim().split(/\s+/).length === 1 };
}

export const ocr: StageDef = {
  name: "ocr",
  timeoutMs: 20_000,
  uses: ["thumb"],
  async run(ctx) {
    const src = pixelSource(ctx);
    if (!src) throw new Skip("no-image");
    const r = await runTool("lightwell-vision", ["ocr", src], { timeoutMs: 20_000, env: ctx.env });
    if (r.code === 5) throw new Skip("vision-unavailable");
    if (r.code !== 0) throw new Error(r.timedOut ? "timeout" : `vision-exit-${r.code}`);
    const out = json<{ text: string; lines: OcrLine[] }>(r);
    const lines = (out.lines ?? []).filter((l) => l.conf >= MIN_CONF && l.text.trim() !== "");
    const body = capText(lines.map((l) => l.text.trim()).join("\n"), CAPS.text_seen);
    const t = bigType(lines);
    ctx.scratch.ocrText = body;
    ctx.scratch.largeType = t.large;
    ctx.scratch.wordmark = t.wordmark;
    return {
      status: "ok",
      body: (p) => {
        p.text_seen = body;
      },
    };
  },
};
