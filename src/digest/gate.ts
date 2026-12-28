import { DESIGN_FAMILY, DESIGN_PHRASES, DESIGN_VERBS, ENGINEERING_AFTER, ENGINEERING_BEFORE, ENGINEERING_CONTEXT, NOT_DESIGN_COMPOUNDS, STRONG_TERMS, VISUAL_THINGS, WEAK_TERMS } from "./lexicon.ts";

export interface GateResult {
  fires: boolean;
  reason: "forced" | "suppressed" | "term" | "none";
  term?: string;
}

const FENCE = /```[\s\S]*?(```|$)|~~~[\s\S]*?(~~~|$)/g;

export const stripFences = (prompt: string): string => prompt.replace(FENCE, " ");

const PASTED = /<pasted_content[^>]*>[\s\S]*?(?:<\/pasted_content>|$)/g;
const IMAGE_MARK = /\[(?:image|img|screenshot|file|pasted text)[^\]]{0,80}\]/gi;
const ARTICLES = new Set(["the", "a", "an", "our", "my", "this", "that", "new", "your", "some"]);
// Longer prompts are mostly pasted material; the first 20,000 characters keep the cost of every regex bounded.
const MAX_CHARS = 20_000;

// What the owner wrote in their own words: no code, pasted blocks, attachment markers, links or file paths.
export function ownWords(prompt: string): string {
  const text = stripFences(prompt.slice(0, MAX_CHARS)).replace(PASTED, " ").replace(/`[^`]{0,500}`/g, " ").replace(IMAGE_MARK, " ");
  return text
    .split(/\s+/)
    .filter((t) => !/[\\/]|:\/\//.test(t))
    .join(" ");
}

// The owner states the task first or last; the middle of a long prompt is usually pasted material (a job post, a log).
const HEAD = 400;
const TAIL = 200;
const window = (t: string): string => (t.length > HEAD + TAIL + 100 ? `${t.slice(0, HEAD)} ${t.slice(-TAIL)}` : t);

// The part of a prompt the gate reads, in the owner's own case: used by the keyword stage (lowercased) and the sentence-vector stage.
export const taskWindow = (prompt: string): string => window(ownWords(prompt));

function engineeringDesign(words: readonly string[], i: number): boolean {
  if (ENGINEERING_BEFORE.has(words[i - 1] ?? "")) return true;
  let j = i + 1;
  while (j < words.length && j <= i + 3 && ARTICLES.has(words[j]!)) j++;
  return ENGINEERING_AFTER.has(words[j] ?? "");
}

// `#taste` always fires and `#notaste` never does. Otherwise a strong design word fires alone, a phrase like
// "make it look" fires, and weak words fire only as two different ones. Code, links, paths and attachment markers are ignored.
// A prompt that talks about errors, tests, logs or the repository fires only when it also asks to design something.
export function gate(prompt: string): GateResult {
  prompt = prompt.slice(0, MAX_CHARS);
  const fenced = stripFences(prompt);
  if (/(^|[^\w])#notaste\b/i.test(fenced)) return { fires: false, reason: "suppressed" };
  if (/(^|[^\w])#taste\b/i.test(fenced)) return { fires: true, reason: "forced" };

  const text = NOT_DESIGN_COMPOUNDS.reduce((t, re) => t.replace(re, " "), window(ownWords(prompt).toLowerCase()));
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.some((w) => ENGINEERING_CONTEXT.has(w)) && !words.some((w, i) => VISUAL_THINGS.has(w) || (DESIGN_VERBS.has(w) && !engineeringDesign(words, i)))) return { fires: false, reason: "none" };
  // A pasted screenshot is a weak signal by itself: "[Image #2] this is how it looks".
  const weak = new Set<string>(/\[(?:image|screenshot)\b/i.test(stripFences(prompt)) ? ["image"] : []);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (STRONG_TERMS.has(w)) {
      if (DESIGN_FAMILY.has(w) && engineeringDesign(words, i)) continue;
      return { fires: true, reason: "term", term: w };
    }
    if (WEAK_TERMS.has(w)) weak.add(w.replace(/ies$/, "y").replace(/([^s])s$/, "$1"));
  }
  for (const re of DESIGN_PHRASES) {
    const m = re.exec(text);
    if (m) return { fires: true, reason: "term", term: m[0] };
  }
  if (weak.size >= 2) return { fires: true, reason: "term", term: [...weak][0] };
  return { fires: false, reason: "none" };
}
