import type { StageDef } from "../context.ts";

const TYPE_LABEL: Record<string, string> = {
  image: "Image",
  screenshot: "Screenshot",
  page: "Page",
  video: "Video",
  audio: "Audio",
  voice: "Voice note",
  text: "Text",
  file: "File",
  prompt: "Prompt",
};

// PRD 5.10 template: `<Type>; <mood>; text: '<first OCR line>'`, at most 160 characters. The word "palette" is left out:
// a prompt that says "palette" would otherwise match every frame's summary.
export function summaryLine(type: string, mood: readonly string[], firstLine: string): string {
  const parts = [TYPE_LABEL[type] ?? "Frame"];
  if (mood.length) parts.push(mood.slice(0, 2).join(", "));
  const line = firstLine.replace(/\s+/g, " ").replace(/'/g, "").trim().slice(0, 60);
  if (line) parts.push(`${type === "audio" || type === "voice" ? "said" : "text"}: '${line}'`);
  return (parts.join("; ") + ".").slice(0, 160);
}

// Status-bar clocks, battery levels and stray glyphs say nothing about a screenshot; the first line with real words does.
export function firstUsefulLine(text: string): string {
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length < 3 || !/\p{L}{2}/u.test(line)) continue;
    if (/^\d{1,2}[:.]\d{2}(\s?[ap]\.?m\.?)?$/i.test(line) || /^\d{1,3}\s?%$/.test(line)) continue;
    return line;
  }
  return "";
}

export const summary: StageDef = {
  name: "summary",
  timeoutMs: 5_000,
  uses: ["meta", "palette", "ocr", "transcript"],
  async run(ctx) {
    const first = firstUsefulLine(ctx.scratch.ocrText ?? ctx.parts.text_seen) || firstUsefulLine(ctx.parts.transcript);
    const mood: string[] = Array.isArray(ctx.fm.mood) ? ctx.fm.mood : [];
    return { status: "ok", patch: { summary: summaryLine(String(ctx.fm.type), mood, first) } };
  },
};
