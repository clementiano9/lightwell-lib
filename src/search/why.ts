export interface WhyInput {
  words: string[];
  light: string[];
  used: number;
  // `<colour name> <hex>` for each query colour the palette is near.
  palette?: string[];
  ownerNote?: boolean;
  pinned?: string;
  similar?: boolean;
  generalTaste?: boolean;
}

const MAX_LEN = 100;

// One short line saying why a frame matched: at most 3 parts, at most 100 characters (PRD 5.12 step 4).
export function buildWhy(w: WhyInput): string {
  const parts: string[] = [];
  if (w.words.length) parts.push("words: " + w.words.slice(0, 3).map((x) => `"${x}"`).join(", "));
  if (w.palette?.length) parts.push("palette near " + w.palette.slice(0, 2).join(", "));
  if (w.light.length) parts.push("light: " + w.light.slice(0, 3).join(", "));
  if (w.ownerNote) parts.push("owner note");
  if (w.used > 0) parts.push(`used ${w.used}x`);
  if (w.pinned) parts.push(`pinned: ${w.pinned}`);
  if (w.similar) parts.push("similar look");
  if (w.generalTaste) parts.push("general taste");
  const line = parts.slice(0, 3).join("; ") || "weak match";
  return line.length <= MAX_LEN ? line : line.slice(0, MAX_LEN - 3) + "...";
}
