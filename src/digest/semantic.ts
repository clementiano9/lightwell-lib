import type { Database } from "bun:sqlite";
import { TEXT_MODEL, cosine, decodeB64, encodeVec } from "../search/vectors.ts";
import { CONTRAST, EXEMPLARS } from "./exemplars.ts";
import { taskWindow } from "./gate.ts";

// Second stage of the design gate (plan risk A5). It runs only when the keyword stage found nothing, and only inside the
// daemon, which keeps one embedding process warm.
export const SEMANTIC = {
  // How many nearest exemplars on each side are averaged.
  k: 5,
  // The prompt must be this much closer to the design side. Measured on tests/fixtures/gate-second-stage.jsonl.
  margin: 0.125,
  // Shorter prompts give a sentence vector too thin to compare.
  minWords: 5,
} as const;

export type Embedder = (text: string) => Promise<Float32Array | null>;

export interface ExemplarVectors {
  design: Float32Array[];
  contrast: Float32Array[];
}

export interface SemanticResult {
  fires: boolean;
  margin: number;
  ms: number;
}

const wordCount = (s: string): number => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

// What is compared: the owner's own words, head and tail of a long prompt.
export function semanticText(prompt: string): string {
  return taskWindow(prompt).replace(/\s+/g, " ").trim();
}

export function semanticCandidate(prompt: string): boolean {
  return wordCount(semanticText(prompt)) >= SEMANTIC.minWords;
}

function meanTop(v: Float32Array, set: readonly Float32Array[], k: number): number {
  const sims = set.map((e) => cosine(v, e)).sort((a, b) => b - a);
  const top = sims.slice(0, k);
  return top.reduce((a, b) => a + b, 0) / Math.max(1, top.length);
}

export function marginOf(v: Float32Array, ex: ExemplarVectors, k: number = SEMANTIC.k): number {
  return meanTop(v, ex.design, k) - meanTop(v, ex.contrast, k);
}

const exemplarKey = (): string => "gx:" + new Bun.CryptoHasher("sha1").update(JSON.stringify([TEXT_MODEL, EXEMPLARS, CONTRAST])).digest("hex").slice(0, 16);

let memo: { key: string; vectors: ExemplarVectors } | null = null;

// For tests: forget the in-memory copy so the next call reads the cache table.
export function resetExemplarMemo(): void {
  memo = null;
}

function pack(vs: readonly Float32Array[]): string {
  const dims = vs[0]?.length ?? 0;
  const all = new Float32Array(vs.length * dims);
  vs.forEach((v, i) => all.set(v, i * dims));
  return JSON.stringify({ dims, n: vs.length, b64: Buffer.from(encodeVec(all)).toString("base64") });
}

function unpack(text: string): Float32Array[] | null {
  try {
    const { dims, n, b64 } = JSON.parse(text) as { dims: number; n: number; b64: string };
    const all = decodeB64(b64);
    if (!dims || all.length !== dims * n) return null;
    return Array.from({ length: n }, (_, i) => all.slice(i * dims, (i + 1) * dims));
  } catch {
    return null;
  }
}

// The exemplar vectors are computed once, kept in the cache's meta table and in memory. Null when they are not there and the
// embedder cannot make them (no helper, or a run with no resident process).
export async function exemplarVectors(db: Database, embed: Embedder, opts: { compute?: boolean } = {}): Promise<ExemplarVectors | null> {
  const key = exemplarKey();
  if (memo?.key === key) return memo.vectors;
  try {
    const row = db.query("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | null;
    if (row) {
      const parsed = JSON.parse(row.value) as { design: string; contrast: string };
      const design = unpack(parsed.design);
      const contrast = unpack(parsed.contrast);
      if (design?.length === EXEMPLARS.length && contrast?.length === CONTRAST.length) {
        memo = { key, vectors: { design, contrast } };
        return memo.vectors;
      }
    }
  } catch {
    /* rebuilt below */
  }
  if (opts.compute === false) return null;
  const embedAll = async (xs: readonly string[]): Promise<Float32Array[] | null> => {
    const out: Float32Array[] = [];
    for (const x of xs) {
      const v = await embed(x);
      if (!v) return null;
      out.push(v);
    }
    return out;
  };
  const design = await embedAll(EXEMPLARS);
  const contrast = design ? await embedAll(CONTRAST) : null;
  if (!design || !contrast) return null;
  try {
    db.query("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)").run(key, JSON.stringify({ design: pack(design), contrast: pack(contrast) }));
  } catch {
    /* a read-only cache: the vectors stay in memory */
  }
  memo = { key, vectors: { design, contrast } };
  return memo.vectors;
}

// null when the stage cannot answer (prompt too short, no embedding available); a result with `fires` otherwise.
export async function semanticGate(db: Database, prompt: string, embed: Embedder): Promise<SemanticResult | null> {
  if (!semanticCandidate(prompt)) return null;
  const t0 = performance.now();
  const ex = await exemplarVectors(db, embed);
  if (!ex) return null;
  const v = await embed(semanticText(prompt));
  if (!v) return null;
  const margin = marginOf(v, ex);
  return { fires: margin >= SEMANTIC.margin, margin, ms: Math.round((performance.now() - t0) * 10) / 10 };
}
