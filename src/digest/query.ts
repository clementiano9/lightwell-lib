import type { Database } from "bun:sqlite";
import { basename } from "node:path";
import { stripFences } from "./gate.ts";
import { DIGEST_STOPWORDS, MAX_QUERY_TOKENS } from "./lexicon.ts";

const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;

// PRD 5.13: drop code, URLs, stopwords and tokens with digits or path separators; keep the first twelve words.
export function promptTokens(prompt: string): string[] {
  const text = stripFences(prompt).replace(/`[^`]*`/g, " ").replace(URL_RE, " ");
  const out: string[] = [];
  for (const raw of text.split(/\s+/)) {
    if (!raw || /[\d/\\]/.test(raw)) continue;
    for (const w of raw.toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) ?? []) {
      const word = w.replace(/^['-]+|['-]+$/g, "");
      if (word.length < 2 || DIGEST_STOPWORDS.has(word) || out.includes(word)) continue;
      out.push(word);
      if (out.length >= MAX_QUERY_TOKENS) return out;
    }
  }
  return out;
}

// The folder name joins the query when some frame was kept `for` it or a group carries that name.
export function projectToken(db: Database, cwd: string | undefined): string | null {
  const name = cwd ? basename(cwd).toLowerCase() : "";
  if (!name || name.length < 2) return null;
  const hit =
    db.query("SELECT 1 FROM frames WHERE lower(for_project) = ? LIMIT 1").get(name) ??
    db.query("SELECT 1 FROM strips WHERE lower(slug) = ? LIMIT 1").get(name);
  return hit ? name : null;
}

export function buildQuery(db: Database, prompt: string, cwd?: string): string[] {
  const tokens = promptTokens(prompt);
  const project = projectToken(db, cwd);
  if (project && !tokens.includes(project)) tokens.push(project);
  return tokens;
}
