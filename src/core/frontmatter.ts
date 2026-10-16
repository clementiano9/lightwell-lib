import { ALWAYS_QUOTED_KEYS, PLAIN_ENUM_KEYS } from "./schema.ts";

export class FrontmatterError extends Error {}

const PLAIN_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/+-]*$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;

const plainCache = new Map<string, boolean>();

// A string may go unquoted only if it passes a strict shape check and the parser hands the same string back.
function plainSafe(s: string): boolean {
  const hit = plainCache.get(s);
  if (hit !== undefined) return hit;
  let ok = false;
  if (s !== "" && s === s.trim() && (PLAIN_RE.test(s) || ISO_RE.test(s))) {
    try {
      const back = Bun.YAML.parse(`[${s}]`) as unknown[];
      ok = back.length === 1 && back[0] === s;
    } catch {
      ok = false;
    }
  }
  if (plainCache.size > 5000) plainCache.clear();
  plainCache.set(s, ok);
  return ok;
}

function keySafe(k: string): boolean {
  if (!KEY_RE.test(k)) return false;
  try {
    const back = Bun.YAML.parse(`{${k}: 1}`) as Record<string, unknown>;
    const keys = Object.keys(back);
    return keys.length === 1 && keys[0] === k;
  } catch {
    return false;
  }
}

export function quote(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (c === 0) out += "\\0";
    else if (c < 0x20 || c === 0x7f || (c >= 0x80 && c <= 0x9f)) out += "\\x" + c.toString(16).padStart(2, "0");
    else if (c === 0x2028 || c === 0x2029 || c === 0xfeff || (c >= 0xd800 && c <= 0xdfff))
      out += "\\u" + c.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + '"';
}

function emitKey(k: string): string {
  return keySafe(k) ? k : quote(k);
}

function emitNumber(n: number, path: readonly string[]): string {
  if (!Number.isFinite(n)) return "null";
  return path[0] === "light" ? n.toFixed(2) : String(n);
}

function emitValue(v: unknown, path: readonly string[], forceQuote: boolean): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return emitNumber(v, path);
  if (typeof v === "string") {
    const last = path[path.length - 1] ?? "";
    if (path.length === 1 && PLAIN_ENUM_KEYS.has(last) && /^[a-z]+$/.test(v)) return v;
    if (forceQuote || ALWAYS_QUOTED_KEYS.has(last) || path.includes("tags_why")) return quote(v);
    return plainSafe(v) ? v : quote(v);
  }
  if (Array.isArray(v)) return "[" + v.map((x) => emitValue(x, path, false)).join(", ") + "]";
  if (typeof v === "object") {
    const parts: string[] = [];
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (x === undefined) continue;
      parts.push(`${emitKey(k)}: ${emitValue(x, [...path, k], false)}`);
    }
    return parts.length === 0 ? "{}" : "{" + parts.join(", ") + "}";
  }
  throw new FrontmatterError(`cannot serialize ${typeof v}`);
}

// Known keys come out in `order`; unknown keys follow in insertion order.
export function serializeFrontmatter(data: Record<string, unknown>, order: readonly string[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  const push = (k: string) => {
    const v = data[k];
    if (v === undefined) return;
    lines.push(`${emitKey(k)}: ${emitValue(v, [k], false)}`);
  };
  for (const k of order) {
    if (k in data) {
      seen.add(k);
      push(k);
    }
  }
  for (const k of Object.keys(data)) if (!seen.has(k)) push(k);
  return lines.join("\n") + (lines.length ? "\n" : "");
}

export function stringifyDoc(data: Record<string, unknown>, body: string, order: readonly string[]): string {
  return `---\n${serializeFrontmatter(data, order)}---\n${body}`;
}

export interface ParsedDoc {
  data: Record<string, unknown>;
  body: string;
}

export function parseDoc(text: string): ParsedDoc {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (!/^---[ \t]*\r?\n/.test(src)) throw new FrontmatterError("missing opening ---");
  const afterOpen = src.indexOf("\n") + 1;
  const re = /^---[ \t]*\r?$/gm;
  re.lastIndex = afterOpen;
  const m = re.exec(src);
  if (!m) throw new FrontmatterError("missing closing ---");
  const yaml = src.slice(afterOpen, m.index);
  let rest = m.index + m[0].length;
  if (src[rest] === "\n") rest += 1;
  let data: unknown;
  try {
    data = yaml.trim() === "" ? {} : Bun.YAML.parse(yaml);
  } catch (e) {
    throw new FrontmatterError(`yaml: ${(e as Error).message.split("\n")[0]}`);
  }
  if (data === null) data = {};
  if (typeof data !== "object" || Array.isArray(data)) throw new FrontmatterError("frontmatter is not a map");
  return { data: data as Record<string, unknown>, body: src.slice(rest) };
}
