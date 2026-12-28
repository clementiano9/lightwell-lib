import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Paths } from "../core/paths.ts";
import { VISUAL_TYPES, type FrameType } from "../core/schema.ts";
import { THRESHOLDS as T } from "../enrich/light.ts";
import { colourHex, deltaE2000, hexToLab } from "./color.ts";
import { synonymsOf } from "./lexicon.ts";
import { embeddingText, ftsGroup, needsEmbedding, parseQuery, type Group, type ParsedQuery } from "./query.ts";
import { cosine, loadTextVectors, nearestByLook, startEmbedding } from "./vectors.ts";
import { buildWhy } from "./why.ts";

// PRD 5.12 step 3. Components a query or frame cannot supply drop out and the rest renormalise.
export const WEIGHTS = { text: 0.4, colour: 0.2, light: 0.2, semantic: 0.1, type: 0.05, feedback: 0.05 } as const;
export const VISUAL_BONUS = 0.02;
// Every "not this" mark multiplies a frame's score by this much. It is below the digest's relevance floor (0.25) because a score
// is at most 1: one mark takes even a perfect match out of the sheets, and two marks (also "avoid") leave it out of everything else.
export const NOT_THIS_FACTOR = 0.2;

// colour = best over query colours and palette of max(0, 1 - dE/dEScale), palette entries weighted by area rank (the file keeps the order, not the areas).
// A palette colour is only called "near" a named colour within nearDE (CIEDE2000). A named colour with chroma of chromaMin or more
// is not matched by a palette colour with less than greyShare of that chroma: a grey is not a dusty rose.
export const COLOUR = { dEScale: 28, areaRank: [1, 0.85, 0.7, 0.55, 0.45, 0.35], evidenceMin: 0.3, nearDE: 11, chromaMin: 12, greyShare: 0.4 } as const;
// Cosine of query and frame text embeddings, mapped from [lo, hi] to [0, 1].
export const SEMANTIC = { lo: 0.2, hi: 0.8 } as const;

const CANDIDATES_PER_GROUP = 200;
const BM25 = "bm25(frames_fts, 0, 4, 4, 3, 3, 3, 2, 1, 1, 1, 1)";

export interface SearchOptions {
  limit?: number;
  type?: FrameType | null;
  warm?: boolean;
  cool?: boolean;
  temp?: number | null;
  bright?: number | null;
  // Embedding of the query text (or a promise of it); frames without a text vector simply do not get a semantic component.
  queryVec?: Float32Array | null | Promise<Float32Array | null>;
  // performance.now() value after which search stops waiting for the query embedding and ranks without it.
  // The CLI sets one so a slow helper cannot push a search past its latency budget; the daemon waits.
  semanticDeadline?: number;
  env?: Record<string, string | undefined>;
}

export interface SearchResult {
  uid: string;
  title: string;
  type: FrameType;
  mood: string[];
  palette: string[];
  why: string;
  path: string;
  thumb: string | null;
  score: number;
}

interface Row {
  uid: string;
  id: string;
  title: string;
  type: FrameType;
  path: string;
  captured_at: string;
  mood: string | null;
  palette: string | null;
  strips: string | null;
  temperature: number | null;
  brightness: number | null;
  grain: number | null;
  saturation: number | null;
  used: number;
  not_this: number;
}

const COLUMNS =
  "uid, id, title, type, path, captured_at, mood, palette, strips, temperature, brightness, grain, saturation, used, not_this";

function list(v: string | null): string[] {
  if (!v) return [];
  try {
    const x: unknown = JSON.parse(v);
    return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
}

// null means the frame carries no data to judge this term, so it is neither a hit nor a miss.
export function lightSatisfied(term: string, r: Pick<Row, "temperature" | "brightness" | "grain" | "saturation">, mood: string[]): boolean | null {
  if (synonymsOf(term).some((s) => mood.includes(s))) return true;
  const { temperature: t, brightness: b, grain: g, saturation: s } = r;
  const hasData = t !== null || b !== null || mood.length > 0;
  if (!hasData) return null;
  switch (term) {
    case "warm": return t === null ? false : t >= T.warm;
    case "cool": return t === null ? false : t <= T.cool;
    case "dusk": return b === null || t === null ? false : b >= T.duskMin && b < T.duskMax && t >= T.duskTemp;
    case "night": return b === null ? false : b < T.night;
    case "dark": return b === null ? false : b < T.dim;
    case "bright":
    case "noon": return b === null ? false : b > T.bright;
    case "grainy":
    case "grain": return g === null ? false : g >= T.grainy;
    case "clean": return g === null ? false : g <= T.clean;
    case "muted": return s === null ? false : s < T.muted;
    case "vivid": return s === null ? false : s > T.vivid;
    case "soft": return b === null || s === null ? false : b >= T.softMin && b <= T.softMax && s < T.softSat;
    default: return false;
  }
}

export interface ColourMatch {
  score: number;
  best: Array<{ name: string; hex: string; score: number; near: boolean }>;
}

// How close a frame's palette is to the colours named in the query; null when there is no palette to judge.
export function colourMatch(names: readonly string[], palette: readonly string[]): ColourMatch | null {
  if (!names.length || !palette.length) return null;
  let sum = 0;
  const best: ColourMatch["best"] = [];
  for (const name of names) {
    const hex = colourHex(name);
    if (!hex) continue;
    const want = hexToLab(hex);
    const wantChroma = Math.hypot(want[1], want[2]);
    let top = { hex: palette[0]!, score: 0 };
    let nearest = { hex: palette[0]!, dE: Infinity };
    palette.forEach((p, i) => {
      const lab = hexToLab(p);
      if (wantChroma >= COLOUR.chromaMin && Math.hypot(lab[1], lab[2]) < wantChroma * COLOUR.greyShare) return;
      const dE = deltaE2000(want, lab);
      const s = Math.max(0, 1 - dE / COLOUR.dEScale) * (COLOUR.areaRank[i] ?? 0.3);
      if (s > top.score) top = { hex: p, score: s };
      if (dE < nearest.dE) nearest = { hex: p, dE };
    });
    const near = nearest.dE <= COLOUR.nearDE;
    sum += top.score;
    best.push({ name, hex: near ? nearest.hex : top.hex, score: top.score, near });
  }
  return best.length ? { score: sum / best.length, best } : null;
}

function groupHits(db: Database, g: Group, type: FrameType | null | undefined, cap: number): Map<string, number> {
  const sql =
    `SELECT f.uid AS uid, ${BM25} AS b FROM frames_fts JOIN frames f ON f.rowid = frames_fts.rowid ` +
    `WHERE frames_fts MATCH ?${type ? " AND f.type = ?" : ""} ORDER BY b LIMIT ${cap}`;
  const args: string[] = [ftsGroup(g)];
  if (type) args.push(type);
  const rows = db.query(sql).all(...args) as Array<{ uid: string; b: number }>;
  const max = rows.reduce((m, r) => Math.max(m, -r.b), 0);
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.uid, max > 0 ? 0.35 + 0.65 * (-r.b / max) : 1);
  return out;
}

function loadRows(db: Database, uids: string[] | null, type: FrameType | null | undefined): Row[] {
  if (uids === null) {
    return db.query(`SELECT ${COLUMNS} FROM frames${type ? " WHERE type = ?" : ""}`).all(...(type ? [type] : [])) as Row[];
  }
  const out: Row[] = [];
  for (let i = 0; i < uids.length; i += 500) {
    const chunk = uids.slice(i, i + 500);
    out.push(
      ...(db.query(`SELECT ${COLUMNS} FROM frames WHERE uid IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as Row[]),
    );
  }
  return out;
}

interface Gathered {
  q: ParsedQuery;
  rows: Row[];
  hits: Map<Group, Map<string, number>>;
  lightTerms: string[];
}

function gather(db: Database, q: ParsedQuery, opts: SearchOptions, cap = CANDIDATES_PER_GROUP): Gathered {
  const lightTerms = [...q.light];
  if (opts.warm) lightTerms.push("warm");
  if (opts.cool) lightTerms.push("cool");
  const hasDials = opts.temp != null || opts.bright != null;
  const hits = new Map<Group, Map<string, number>>();
  for (const g of q.groups) hits.set(g, groupHits(db, g, opts.type, cap));
  const scanned = q.colour.length > 0 || lightTerms.length > 0 || hasDials || (q.groups.length === 0 && q.types.length > 0);
  let rows: Row[];
  if (scanned) rows = loadRows(db, null, opts.type);
  else {
    const uids = new Set<string>();
    for (const m of hits.values()) for (const u of m.keys()) uids.add(u);
    rows = loadRows(db, [...uids], opts.type);
  }
  return { q, rows, hits, lightTerms };
}

// Semantic similarity can lift a frame by at most this much, so frames further below the cut than this are never worth a vector read.
const SEMANTIC_LIFT = 0.2;
const SEMANTIC_MAX_ROWS = 400;

interface Scored {
  row: Row;
  num: number;
  den: number;
  score: number;
  matched: Group[];
  satisfiedLight: string[];
  colour: ColourMatch | null;
}

// The semantic component is read for frames that could reach the first `window` places; Infinity reads it for every match.
function scoreRows(db: Database, g: Gathered, opts: SearchOptions, queryVec: Float32Array | null, window: number): Scored[] {
  const { q, rows, hits, lightTerms } = g;
  const bonus = (r: Row) => (VISUAL_TYPES.includes(r.type) ? VISUAL_BONUS : 0);
  const finish = (num: number, den: number, r: Row) => Math.min(1, Math.round((num / den + bonus(r)) * NOT_THIS_FACTOR ** r.not_this * 1000) / 1000);

  const scored: Scored[] = [];
  for (const r of rows) {
    const mood = list(r.mood);
    const matched: Group[] = [];
    let textSum = 0;
    for (const [grp, m] of hits) {
      const s = m.get(r.uid);
      if (s === undefined) continue;
      textSum += s;
      matched.push(grp);
    }
    const text = q.groups.length ? textSum / q.groups.length : undefined;

    let light: number | undefined;
    const satisfiedLight: string[] = [];
    const judged: number[] = [];
    for (const term of lightTerms) {
      const ok = lightSatisfied(term, r, mood);
      if (ok === null) continue;
      judged.push(ok ? 1 : 0);
      if (ok) satisfiedLight.push(term);
    }
    if (opts.temp != null && r.temperature !== null) judged.push(Math.max(0, 1 - Math.abs(r.temperature - opts.temp) * 2));
    if (opts.bright != null && r.brightness !== null) judged.push(Math.max(0, 1 - Math.abs(r.brightness - opts.bright) * 2));
    if (judged.length) light = judged.reduce((a, b) => a + b, 0) / judged.length;

    const colour = q.colour.length ? colourMatch(q.colour, list(r.palette)) : null;
    const type = q.types.length ? (q.types.includes(r.type) ? 1 : 0) : undefined;
    const feedback = Math.min(1, Math.max(0, 0.5 + 0.1 * r.used - 0.2 * r.not_this));

    const colourEvidence = colour && colour.score >= COLOUR.evidenceMin ? colour.score : 0;
    const evidence = (text ?? 0) + (light ?? 0) + (type ?? 0) + colourEvidence;
    if (evidence <= 0) continue;

    const parts: Array<[number, number | undefined]> = [
      [WEIGHTS.text, text],
      [WEIGHTS.colour, colour?.score],
      [WEIGHTS.light, light],
      [WEIGHTS.type, type],
      [WEIGHTS.feedback, feedback],
    ];
    let num = 0;
    let den = 0;
    for (const [w, v] of parts) {
      if (v === undefined) continue;
      num += w * v;
      den += w;
    }
    scored.push({ row: r, num, den, score: finish(num, den, r), matched, satisfiedLight, colour });
  }
  const order = (a: Scored, b: Scored) =>
    b.score - a.score || (a.row.captured_at < b.row.captured_at ? 1 : a.row.captured_at > b.row.captured_at ? -1 : 0) || (a.row.uid < b.row.uid ? 1 : -1);
  scored.sort(order);

  if (queryVec && scored.length) {
    const cut = (scored[Math.min(window, scored.length) - 1]?.score ?? 0) - SEMANTIC_LIFT;
    const near = window === Infinity ? scored : scored.filter((s) => s.score >= cut).slice(0, SEMANTIC_MAX_ROWS);
    const vecs = loadTextVectors(db, near.map((s) => s.row.uid));
    for (const s of near) {
      const v = vecs.get(s.row.uid);
      if (!v) continue;
      const sem = Math.min(1, Math.max(0, (cosine(queryVec, v) - SEMANTIC.lo) / (SEMANTIC.hi - SEMANTIC.lo)));
      s.score = finish(s.num + WEIGHTS.semantic * sem, s.den + WEIGHTS.semantic, s.row);
    }
    scored.sort(order);
  }
  return scored;
}

function toResults(db: Database, paths: Paths, q: ParsedQuery, scored: readonly Scored[]): SearchResult[] {
  const pinned = new Map((db.query("SELECT slug, title FROM strips WHERE pinned = 1").all() as Array<{ slug: string; title: string }>).map((s) => [s.slug, s.title]));
  const words = [...q.free, ...q.light, ...q.colour].flatMap((w) => synonymsOf(w));
  return scored.map(({ row: r, score, matched, satisfiedLight, colour }) => {
    const nearColour = (colour?.best ?? []).filter((b) => b.near);
    const nearNames = new Set(nearColour.map((b) => b.name));
    const lightWhy = satisfiedLight.filter((t) => !matched.some((m) => m.label === t));
    const strip = list(r.strips).find((s) => pinned.has(s));
    return {
      uid: r.uid,
      title: r.title,
      type: r.type,
      mood: list(r.mood),
      palette: list(r.palette),
      why: buildWhy({
        words: matched.filter((m) => !nearNames.has(m.label)).map((m) => m.label),
        palette: nearColour.map((b) => `${b.name} ${b.hex}`),
        light: lightWhy,
        ownerNote: words.length > 0 && noteMentions(db, r.uid, words),
        used: r.used,
        pinned: strip ? pinned.get(strip) : undefined,
      }),
      path: join(paths.library, r.path),
      thumb: existsSync(join(paths.library, "assets", r.id, "thumb.jpg")) ? `assets/${r.id}/thumb.jpg` : null,
      score,
    };
  });
}

function rank(db: Database, paths: Paths, g: Gathered, opts: SearchOptions, queryVec: Float32Array | null): SearchResult[] {
  const limit = Math.max(1, Math.min(opts.limit ?? 20, 200));
  return toResults(db, paths, g.q, scoreRows(db, g, opts, queryVec, limit).slice(0, limit));
}

function noteMentions(db: Database, uid: string, words: readonly string[]): boolean {
  const row = db.query("SELECT note FROM frames_fts WHERE rowid = (SELECT rowid FROM frames WHERE uid = ?)").get(uid) as { note: string } | null;
  const note = row?.note?.toLowerCase();
  return !!note && words.some((w) => note.includes(w));
}

// Synchronous ranking; the semantic component is used only when the caller already holds the query embedding.
export function searchFrames(db: Database, paths: Paths, query: string | ParsedQuery, opts: SearchOptions = {}): SearchResult[] {
  const q = typeof query === "string" ? parseQuery(query) : query;
  const vec = opts.queryVec instanceof Float32Array ? opts.queryVec : null;
  return rank(db, paths, gather(db, q, opts), opts, vec);
}

// Starts the query embedding as early as possible (the helper takes about 60 ms), or returns null when it cannot help.
export function startQueryEmbedding(db: Database, query: string | ParsedQuery, env?: Record<string, string | undefined>): Promise<Float32Array | null> | null {
  const q = typeof query === "string" ? parseQuery(query) : query;
  return needsEmbedding(q) ? startEmbedding(db, embeddingText(q), env) : null;
}

// Full ranking. Candidates are gathered while the query embedding is computed; with a deadline, a late embedding is dropped.
export async function search(db: Database, paths: Paths, query: string | ParsedQuery, opts: SearchOptions = {}): Promise<SearchResult[]> {
  const q = typeof query === "string" ? parseQuery(query) : query;
  const pending = opts.queryVec !== undefined ? opts.queryVec : startQueryEmbedding(db, q, opts.env);
  const gathered = gather(db, q, opts);
  let vec: Float32Array | null = null;
  if (pending) {
    const left = opts.semanticDeadline === undefined ? Infinity : opts.semanticDeadline - performance.now();
    if (left === Infinity) vec = await pending;
    else if (left > 0) vec = await Promise.race([pending, new Promise<null>((r) => setTimeout(() => r(null), left))]);
  }
  return rank(db, paths, gathered, opts, vec);
}

export interface SearchPage {
  results: SearchResult[];
  total: number;
  types: Partial<Record<FrameType, number>>;
}

function pageOf<T>(all: readonly T[], typeOf: (x: T) => FrameType, type: FrameType | null | undefined, offset: number, limit: number) {
  const types: SearchPage["types"] = {};
  for (const x of all) types[typeOf(x)] = (types[typeOf(x)] ?? 0) + 1;
  const matching = type ? all.filter((x) => typeOf(x) === type) : all;
  return { slice: matching.slice(offset, offset + limit), total: matching.length, types };
}

// One page of every match. The order never depends on offset or limit, so pages of one query do not overlap or skip.
export async function searchPage(db: Database, paths: Paths, query: string, opts: SearchOptions & { offset?: number } = {}): Promise<SearchPage> {
  const q = parseQuery(query);
  const pending = opts.queryVec !== undefined ? opts.queryVec : startQueryEmbedding(db, q, opts.env);
  const all = { ...opts, type: null };
  const gathered = gather(db, q, all, -1);
  const scored = scoreRows(db, gathered, all, pending ? await pending : null, Infinity);
  const page = pageOf(scored, (s) => s.row.type, opts.type, opts.offset ?? 0, opts.limit ?? 20);
  return { results: toResults(db, paths, q, page.slice), total: page.total, types: page.types };
}

export function likePage(db: Database, paths: Paths, uid: string, opts: { type?: FrameType | null; offset?: number; limit?: number } = {}): SearchPage {
  const page = pageOf(likeFrames(db, paths, uid, Infinity), (r) => r.type, opts.type, opts.offset ?? 0, opts.limit ?? 20);
  return { results: page.slice, total: page.total, types: page.types };
}

// Frames that look like the given one, nearest first (PRD 5.12 step 5).
export function likeFrames(db: Database, paths: Paths, uid: string, limit = 20): SearchResult[] {
  const near = nearestByLook(db, uid, limit);
  if (!near.length) return [];
  const rows = loadRows(db, near.map((n) => n.uid), null);
  const byUid = new Map(rows.map((r) => [r.uid, r]));
  const out: SearchResult[] = [];
  for (const n of near) {
    const r = byUid.get(n.uid);
    if (!r) continue;
    out.push({
      uid: r.uid,
      title: r.title,
      type: r.type,
      mood: list(r.mood),
      palette: list(r.palette),
      why: buildWhy({ words: [], light: [], used: r.used, similar: true }),
      path: join(paths.library, r.path),
      thumb: existsSync(join(paths.library, "assets", r.id, "thumb.jpg")) ? `assets/${r.id}/thumb.jpg` : null,
      score: Math.round((1 / (1 + n.distance)) * 1000) / 1000,
    });
  }
  return out;
}
