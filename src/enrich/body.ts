import { splitBody, type BodyParts } from "../core/frame.ts";

export const CAPS = { text_seen: 4000, transcript: 4000, page: 2000 } as const;

export function capText(s: string, max: number): string {
  const t = s.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.search(/\s\S*$/);
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trim();
}

// Generated sections come in a fixed order; the owner's own text and headings are carried over verbatim.
export function composeBody(title: string, p: BodyParts): string {
  const out: string[] = [`# ${title}`];
  if (p.preamble) out.push(p.preamble);
  if (p.text_seen) out.push(`## Text seen\n${p.text_seen}`);
  if (p.transcript) out.push(`## Transcript\n${p.transcript}`);
  if (p.page) out.push(`## Page\n${p.page}`);
  if (p.other) out.push(p.other);
  return out.join("\n\n") + "\n";
}

export function editBody(body: string, title: string, edit: (parts: BodyParts) => void): string {
  const parts = splitBody(body);
  edit(parts);
  return composeBody(title, parts);
}
