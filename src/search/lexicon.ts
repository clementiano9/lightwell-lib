import colourNames from "./colornames.json";
import type { FrameType } from "../core/schema.ts";

// Longest names first so "dusty rose" is matched before "rose".
export const COLOUR_NAMES: string[] = Object.keys(colourNames).sort(
  (a, b) => b.split(" ").length - a.split(" ").length || b.length - a.length || a.localeCompare(b),
);
export const COLOUR_MAX_WORDS = Math.max(...COLOUR_NAMES.map((n) => n.split(" ").length));

export const LIGHT_TERMS: ReadonlySet<string> = new Set([
  "warm", "cool", "dusk", "night", "dark", "bright", "noon", "grainy", "grain", "clean", "muted", "vivid", "soft",
]);

// A query word may stand for several frame types (PRD 5.12).
export const TYPE_TERMS: Readonly<Record<string, readonly FrameType[]>> = {
  screenshot: ["screenshot"],
  page: ["page"],
  article: ["page"],
  video: ["video"],
  image: ["image"],
  photo: ["image"],
  voice: ["voice"],
  audio: ["audio", "voice"],
  text: ["text"],
  prompt: ["prompt"],
};

// Each group is symmetric: any member finds every other member.
export const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["grainy", "grain", "noise", "film"],
  ["dusk", "sunset", "twilight", "evening"],
  ["wordmark", "logo", "logotype"],
  ["card", "cards", "tile"],
];

export const STOPWORDS: ReadonlySet<string> = new Set([
  "a", "an", "the", "of", "for", "and", "with", "in", "on", "to", "my", "from", "that", "this", "is", "it", "some", "at", "by", "or",
]);

export function synonymsOf(term: string): string[] {
  for (const g of SYNONYM_GROUPS) if (g.includes(term)) return [term, ...g.filter((x) => x !== term)];
  return [term];
}

export function singularType(word: string): string {
  if (TYPE_TERMS[word]) return word;
  const stem = word.endsWith("s") ? word.slice(0, -1) : word;
  return TYPE_TERMS[stem] ? stem : word;
}
