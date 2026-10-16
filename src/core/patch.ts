import type { Database } from "bun:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./fsutil.ts";
import { localDate } from "./ids.ts";
import type { Paths } from "./paths.ts";

// PRD 5.8. The generated block sits between two markers; whatever the owner wrote around it is never touched.
export const PATCH_START = "<!-- lightwell:patch:start (generated; edit below the end marker) -->";
export const PATCH_END = "<!-- lightwell:patch:end -->";
const DEFAULT_HEAD = "# Patch\n";
const DEFAULT_TAIL = "## Owner notes\n";
const TYPE_WORDS = ["grotesque", "sans", "serif", "mono", "slab", "script", "wordmark", "heavy", "light", "condensed"];
const WEIGHT_ONLY = new Set(["light"]);
const CLUSTER_DE = 14;
const MAX_AVOID = 5;
const MAX_TYPE_PHRASES = 3;

export interface PatchData {
  palette: string[];
  mood: string[];
  type: string;
  avoid: string;
  from: string;
}

interface Row {
  uid: string;
  title: string;
  palette: string | null;
  mood: string | null;
  tags_owner: string | null;
  strips: string | null;
  used: number;
  not_this: number;
  note: string | null;
}

const list = (v: string | null): string[] => {
  if (!v) return [];
  try {
    const x: unknown = JSON.parse(v);
    return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
};

function hexToLab(hex: string): [number, number, number] {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const x = (0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95047;
  const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const z = (0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

const dE = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Area-weighted palette: the first colour of a frame counts most, frames the owner pinned or used count double,
// and colours closer than a visible step merge into the heaviest of them.
export function clusterPalette(frames: Array<{ palette: string[]; weight: number }>, max = 6): string[] {
  const weights = new Map<string, number>();
  for (const f of frames) f.palette.forEach((hex, i) => weights.set(hex.toLowerCase(), (weights.get(hex.toLowerCase()) ?? 0) + f.weight / (i + 1)));
  const sorted = [...weights.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const clusters: Array<{ hex: string; lab: [number, number, number]; weight: number }> = [];
  for (const [hex, w] of sorted) {
    const lab = hexToLab(hex);
    const hit = clusters.find((c) => dE(c.lab, lab) < CLUSTER_DE);
    if (hit) hit.weight += w;
    else clusters.push({ hex, lab, weight: w });
  }
  return clusters.sort((a, b) => b.weight - a.weight || (a.hex < b.hex ? -1 : 1)).slice(0, max).map((c) => c.hex);
}

export function typePhrases(notes: readonly string[], ownerTags: readonly string[]): string[] {
  const counts = new Map<string, number>();
  const bump = (p: string) => counts.set(p, (counts.get(p) ?? 0) + 1);
  for (const note of notes) {
    for (const clause of note.split(/[.;,\n]+/)) {
      const phrase = clause.replace(/\s+/g, " ").trim().toLowerCase();
      if (!phrase) continue;
      const hits = TYPE_WORDS.filter((w) => new RegExp(`\\b${w}\\b`).test(phrase));
      // "dusk light" is lighting, not a typeface: a weight word counts only beside another type word.
      if (hits.length === 0 || hits.every((h) => WEIGHT_ONLY.has(h))) continue;
      bump(phrase);
    }
  }
  for (const t of ownerTags) if (TYPE_WORDS.includes(t.toLowerCase())) bump(t.toLowerCase());
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAX_TYPE_PHRASES).map(([p]) => p);
}

function loadRows(db: Database, strip?: string): Row[] {
  const rows = db
    .query(
      `SELECT f.uid, f.title, f.palette, f.mood, f.tags_owner, f.strips, f.used, f.not_this, fts.note AS note
         FROM frames f JOIN frames_fts fts ON fts.rowid = f.rowid ORDER BY f.uid`,
    )
    .all() as Row[];
  return strip ? rows.filter((r) => list(r.strips).includes(strip)) : rows;
}

const isAvoided = (r: Row): boolean => list(r.tags_owner).includes("avoid") || r.not_this >= 2;

// The test of isAvoided for a SQL query over the cache; `alias` names the frames table in that query. Lists that hand frames over
// without ranking them pass marks = 1, so a single "not this" also keeps a frame out of them, as it does out of ranked sheets.
export const avoidedSql = (alias = "f", marks = 2): string =>
  `(coalesce(${alias}.not_this, 0) >= ${Math.max(1, Math.floor(marks))} OR EXISTS (SELECT 1 FROM json_each(${alias}.tags_owner) WHERE value = 'avoid'))`;

export function computePatch(db: Database, opts: { strip?: string; now?: Date } = {}): PatchData {
  const all = loadRows(db, opts.strip);
  const pinned = new Set((db.query("SELECT slug FROM strips WHERE pinned = 1").all() as Array<{ slug: string }>).map((r) => r.slug));
  const chosen = (r: Row) => r.used > 0 || list(r.strips).some((s) => pinned.has(s));
  // Frames the owner steered away from are not part of the taste the style guide describes.
  const rows = all.filter((r) => !isAvoided(r));
  // Until something is pinned or used, a note is the only sign of which frames are the owner's own.
  const noteWeighted = !rows.some(chosen);
  const weightOf = (r: Row) => (chosen(r) || (noteWeighted && (r.note ?? "").trim() !== "") ? 2 : 1);

  const moodCounts = new Map<string, number>();
  for (const r of rows) for (const m of list(r.mood)) moodCounts.set(m, (moodCounts.get(m) ?? 0) + weightOf(r));
  const mood = [...moodCounts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 4).map(([m]) => m);

  const avoid = all
    .filter(isAvoided)
    .map((r) => r.title.replace(/[|\r\n]+/g, " ").trim())
    .filter(Boolean)
    .sort()
    .slice(0, MAX_AVOID)
    .join("; ");

  const owned = rows.filter((r) => r.note || list(r.tags_owner).length);
  const type = typePhrases(
    owned.map((r) => r.note ?? ""),
    owned.flatMap((r) => list(r.tags_owner)),
  ).join("; ");

  const date = localDate(opts.now ?? new Date());
  return {
    palette: clusterPalette(rows.map((r) => ({ palette: list(r.palette), weight: weightOf(r) }))),
    mood,
    type,
    avoid,
    from: opts.strip ? `group ${opts.strip}; updated ${date}` : `pinned strips and frames marked used; updated ${date}`,
  };
}

export function renderPatchBlock(p: PatchData): string {
  const lines = [PATCH_START];
  if (p.palette.length) lines.push(`palette: ${p.palette.join(" ")}`);
  if (p.mood.length) lines.push(`mood: ${p.mood.join(", ")}`);
  if (p.type) lines.push(`type: ${p.type}`);
  if (p.avoid) lines.push(`avoid: ${p.avoid}`);
  lines.push(`from: ${p.from}`, PATCH_END);
  return lines.join("\n");
}

export function parsePatchBlock(text: string): PatchData | null {
  const s = text.indexOf(PATCH_START);
  const e = text.indexOf(PATCH_END);
  if (s === -1 || e === -1 || e < s) return null;
  const out: PatchData = { palette: [], mood: [], type: "", avoid: "", from: "" };
  for (const line of text.slice(s + PATCH_START.length, e).split("\n")) {
    const m = /^(palette|mood|type|avoid|from):\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    const v = m[2]!.trim();
    if (m[1] === "palette") out.palette = v.split(/\s+/).filter((h) => /^#[0-9a-f]{6}$/i.test(h));
    else if (m[1] === "mood") out.mood = v.split(",").map((x) => x.trim()).filter(Boolean);
    else out[m[1] as "type" | "avoid" | "from"] = v;
  }
  return out;
}

// Replaces only the generated block. Text before the start marker and after the end marker stays byte for byte.
export function spliceGenerated(existing: string | null, block: string, defaults: { head: string; tail: string }): string {
  if (existing !== null) {
    const s = existing.indexOf(PATCH_START);
    const e = existing.indexOf(PATCH_END);
    if (s !== -1 && e !== -1 && e > s) return existing.slice(0, s) + block + existing.slice(e + PATCH_END.length);
    return existing.replace(/\s*$/, "") + `\n\n${block}\n`;
  }
  return `${defaults.head}${block}\n${defaults.tail}`;
}

// A group file is the owner's introduction, then (once the group is pinned) a `## Patch` section holding the block.
export function spliceStripBody(body: string, block: string): string {
  const s = body.indexOf(PATCH_START);
  const e = body.indexOf(PATCH_END);
  if (s !== -1 && e !== -1 && e > s) return body.slice(0, s) + block + body.slice(e + PATCH_END.length);
  const intro = body.replace(/\s+$/, "");
  return `${intro}${intro ? "\n\n" : ""}## Patch\n${block}\n`;
}

export const patchFile = (paths: Paths): string => join(paths.library, "PATCH.md");

export function readLibraryPatch(paths: Paths): PatchData | null {
  try {
    return parsePatchBlock(readFileSync(patchFile(paths), "utf8"));
  } catch {
    return null;
  }
}

// Writes the library's PATCH.md; returns whether the file changed.
export function writeLibraryPatch(db: Database, paths: Paths, now = new Date()): boolean {
  const file = patchFile(paths);
  const existing = existsSync(file) ? readFileSync(file, "utf8") : null;
  const next = spliceGenerated(existing, renderPatchBlock(computePatch(db, { now })), { head: DEFAULT_HEAD, tail: DEFAULT_TAIL });
  if (next === existing) return false;
  writeFileAtomic(file, next);
  return true;
}
