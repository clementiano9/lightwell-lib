import type { FrameType } from "../core/schema.ts";
import { COLOUR_MAX_WORDS, COLOUR_NAMES, LIGHT_TERMS, STOPWORDS, TYPE_TERMS, singularType, synonymsOf } from "./lexicon.ts";

export interface Group {
  kind: "free" | "light" | "colour" | "phrase";
  label: string;
  alts: string[];
}

export interface ParsedQuery {
  raw: string;
  colour: string[];
  light: string[];
  typeWords: string[];
  types: FrameType[];
  free: string[];
  groups: Group[];
}

const COLOUR_SET = new Set(COLOUR_NAMES);

function tokens(s: string): string[] {
  return (s.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? []) as string[];
}

// Wraps text as one FTS5 phrase; a double quote inside is doubled, which is how FTS5 escapes it.
export function ftsEscape(s: string): string {
  return `"${s.replace(/"/g, '""')}"`;
}

export function ftsGroup(g: Group): string {
  return "(" + g.alts.map(ftsEscape).join(" OR ") + ")";
}

export function parseQuery(q: string): ParsedQuery {
  const parsed: ParsedQuery = { raw: q, colour: [], light: [], typeWords: [], types: [], free: [], groups: [] };
  const phrases: string[] = [];
  const rest = q.replace(/"([^"]*)"/g, (_m, inner: string) => {
    const t = tokens(inner);
    if (t.length) phrases.push(t.join(" "));
    return " ";
  });

  for (const p of phrases) parsed.groups.push({ kind: "phrase", label: p, alts: [p] });

  let words = tokens(rest);
  const content = words.filter((w) => !STOPWORDS.has(w));
  if (content.length) words = content;

  for (let i = 0; i < words.length; ) {
    let matched = 0;
    for (let n = Math.min(COLOUR_MAX_WORDS, words.length - i); n >= 1; n--) {
      if (COLOUR_SET.has(words.slice(i, i + n).join(" "))) {
        matched = n;
        break;
      }
    }
    if (matched) {
      const name = words.slice(i, i + matched).join(" ");
      parsed.colour.push(name);
      parsed.groups.push({ kind: "colour", label: name, alts: [name] });
      i += matched;
      continue;
    }
    const w = words[i]!;
    const typeWord = singularType(w);
    if (TYPE_TERMS[typeWord]) {
      parsed.typeWords.push(typeWord);
      for (const t of TYPE_TERMS[typeWord]!) if (!parsed.types.includes(t)) parsed.types.push(t);
    } else if (LIGHT_TERMS.has(w)) {
      parsed.light.push(w);
      parsed.groups.push({ kind: "light", label: w, alts: synonymsOf(w) });
    } else {
      parsed.free.push(w);
      parsed.groups.push({ kind: "free", label: w, alts: synonymsOf(w) });
    }
    i++;
  }
  return parsed;
}

// A query made only of colour, light and type words is fully answered by the palette and light values; embedding it
// would cost a helper start for a vector that adds nothing. Free words and quoted phrases are what the embedding is for.
export const needsEmbedding = (q: ParsedQuery): boolean => q.groups.some((g) => g.kind === "free" || g.kind === "phrase");

// What the query embedding is computed from: the words the search actually uses.
export const embeddingText = (q: ParsedQuery): string => q.groups.map((g) => g.label).join(" ");
