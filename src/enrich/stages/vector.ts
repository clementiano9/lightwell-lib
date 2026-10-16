import { IMAGE_MODEL, TEXT_MODEL, decodeB64, embedText, storeVector } from "../../search/vectors.ts";
import { Skip, scenePixels, type StageContext, type StageDef } from "../context.ts";
import { json, requireTool, run } from "../tools.ts";

// Everything the owner would use to describe the frame, in the order the PRD lists it.
export function embeddingText(ctx: StageContext): string {
  const fm = ctx.fm;
  const list = (v: unknown) => (Array.isArray(v) ? v.join(" ") : "");
  return [fm.title, fm.summary, fm.note, list(fm.mood), list(fm.tags), ctx.parts.text_seen.slice(0, 500), ctx.parts.transcript.slice(0, 500)]
    .filter((x) => typeof x === "string" && x.trim() !== "")
    .join(". ")
    .slice(0, 900);
}

export const vector: StageDef = {
  name: "vector",
  timeoutMs: 10_000,
  uses: ["meta", "thumb", "palette", "ocr", "labels", "transcript", "tags", "summary"],
  async run(ctx) {
    const vision = requireTool("lightwell-vision", ctx.env);
    let stored = 0;
    const pixels = scenePixels(ctx);
    if (pixels) {
      const r = await run([vision, "featureprint", pixels], { timeoutMs: 10_000, env: ctx.env });
      if (r.code === 0) {
        storeVector(ctx.db, ctx.uid, "image", IMAGE_MODEL, decodeB64(json<{ data_b64: string }>(r).data_b64));
        stored++;
      } else if (r.code !== 5) throw new Error(r.timedOut ? "timeout" : `vision-exit-${r.code}`);
    }
    const text = embeddingText(ctx);
    const v = text ? await embedText(text, ctx.env, 10_000) : null;
    if (v) {
      storeVector(ctx.db, ctx.uid, "text", TEXT_MODEL, v);
      stored++;
    }
    if (stored === 0) throw new Skip(pixels ? "vision-unavailable" : "nothing-to-embed");
    return { status: "ok" };
  },
};
