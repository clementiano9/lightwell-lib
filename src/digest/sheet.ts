import type { Database } from "bun:sqlite";
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { emit } from "../core/emit.ts";
import type { Config } from "../core/config.ts";
import { isoLocal } from "../core/ids.ts";
import { avoidedSql, computePatch, readLibraryPatch, type PatchData } from "../core/patch.ts";
import { assetsDir, type Paths } from "../core/paths.ts";
import { SheetExistsError, newSheetId, saveSheet, type Harness } from "../core/sheets.ts";
import { buildWhy } from "../search/why.ts";
import { search } from "../search/rank.ts";
import { gate } from "./gate.ts";
import { buildQuery } from "./query.ts";
import { semanticGate, type Embedder } from "./semantic.ts";

export const SOFT_CAP = 7800;
export const HARD_CAP = 8000;
const VIEWABLE = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const INTRO =
  "These are the owner's saved design references, ranked for this task. Fields: title | type | mood | palette | why | frame file | image. The owner prefers work that reuses these hex values and moods and names the references it drew on.";

export interface SheetFrame {
  uid: string;
  title: string;
  type: string;
  mood: string[];
  palette: string[];
  why: string;
  path: string;
  image: string | null;
  score: number;
}

export interface SheetInput {
  sheetId: string;
  taskHead: string | null;
  frames: readonly SheetFrame[];
  patch: PatchData | null;
  library: string;
}

// Fields lose the characters the format uses as separators, and anything that is not plain text.
export function field(s: string, max: number): string {
  const t = s
    .replace(/[|<>]/g, " ")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? t.slice(0, max - 3).trimEnd() + "..." : t;
}

const hex = (list: readonly string[], n: number): string => list.filter((h) => /^#[0-9a-fA-F]{6}$/.test(h)).slice(0, n).join(" ");

export function frameLine(rank: number, f: SheetFrame): string {
  const mood = f.mood.slice(0, 3).map((m) => field(m, 24)).filter(Boolean).join(", ");
  return [
    `${rank}. ${field(f.title, 60) || "untitled"}`,
    field(f.type, 12).toLowerCase() || "file",
    mood,
    hex(f.palette, 4),
    field(f.why, 100),
    f.path,
    f.image ?? "no image",
  ].join(" | ");
}

export function patchLine(p: PatchData | null): string | null {
  if (!p) return null;
  const parts: string[] = [];
  const palette = hex(p.palette, 6);
  if (palette) parts.push(`palette ${palette}`);
  const mood = p.mood.slice(0, 4).map((m) => field(m, 24)).filter(Boolean).join(", ");
  if (mood) parts.push(`mood ${mood}`);
  const type = field(p.type, 80);
  if (type) parts.push(`type ${type}`);
  const avoid = field(p.avoid, 100);
  if (avoid) parts.push(`avoid ${avoid}`);
  return parts.length ? `Patch: ${parts.join(" | ")}` : null;
}

export function renderSheet(i: SheetInput): string {
  const build = (frames: readonly SheetFrame[]): string => {
    const n = frames.length;
    const lines = [
      `Lightwell: ${n} reference${n === 1 ? "" : "s"}, run \`taste why\``,
      i.taskHead ? `Sheet ${i.sheetId} for "${i.taskHead}"` : `Sheet ${i.sheetId}`,
      INTRO,
      ...frames.map((f, idx) => frameLine(idx + 1, f)),
    ];
    const patch = patchLine(i.patch);
    if (patch) lines.push(patch);
    lines.push(`More: MCP server "lightwell" (search_references, get_reference), or read ${i.library}/INDEX.md`);
    return lines.join("\n");
  };
  let frames = i.frames;
  let text = build(frames);
  while (text.length > SOFT_CAP && frames.length > 0) {
    frames = frames.slice(0, -1);
    text = build(frames);
  }
  if (text.length >= HARD_CAP) throw new Error(`sheet is ${text.length} characters, over the ${HARD_CAP} cap`);
  return text;
}

export function taskHeadOf(prompt: string): string {
  return field(prompt.replace(/"/g, "'"), 80);
}

export function imageFor(paths: Paths, id: string): string | null {
  const dir = join(assetsDir(paths), id);
  const thumb = join(dir, "thumb.jpg");
  if (existsSync(thumb)) return thumb;
  try {
    const original = readdirSync(dir).find((n) => n.startsWith("original.") && VIEWABLE.has(n.slice(n.lastIndexOf(".") + 1).toLowerCase()));
    return original ? join(dir, original) : null;
  } catch {
    return null;
  }
}

interface Raw {
  uid: string;
  title: string;
  type: string;
  mood: string[];
  palette: string[];
  why: string;
  path: string;
  score: number;
}

const parseList = (v: string | null): string[] => {
  try {
    const x: unknown = JSON.parse(v ?? "[]");
    return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
};

// Pinned-group frames, most used first: the owner's standing taste when the prompt matches too little.
function pinnedFill(db: Database, paths: Paths, skip: ReadonlySet<string>, n: number): Raw[] {
  const rows = db
    .query(
      `SELECT uid, title, type, mood, palette, path, used FROM frames
        WHERE NOT ${avoidedSql("frames", 1)} AND EXISTS (SELECT 1 FROM json_each(frames.strips) j JOIN strips s ON s.slug = j.value WHERE s.pinned = 1)
        ORDER BY used DESC, captured_at DESC, uid DESC LIMIT ?`,
    )
    .all(n + skip.size) as Array<{ uid: string; title: string; type: string; mood: string | null; palette: string | null; path: string; used: number }>;
  return rows
    .filter((r) => !skip.has(r.uid))
    .slice(0, n)
    .map((r) => ({
      uid: r.uid,
      title: r.title,
      type: r.type,
      mood: parseList(r.mood),
      palette: parseList(r.palette),
      why: buildWhy({ words: [], light: [], used: r.used, generalTaste: true }),
      path: join(paths.library, r.path),
      score: 0,
    }));
}

export interface DigestInput {
  prompt: string;
  harness?: Harness;
  event?: string;
  session?: string;
  cwd?: string;
  max?: number;
  // Apply the design gate (default: yes for harness hooks, no for `cli` and `mcp`, which asked on purpose).
  gate?: boolean;
  // The caller already ran the sentence-vector stage and it fired, so the keyword gate is not asked again.
  via?: "semantic";
  // The daemon's resident embedding. With it, a prompt no keyword caught gets the second gate stage; without it, it does not.
  embed?: Embedder;
  save?: boolean;
  now?: Date;
  // Test hook for the id suffix.
  random?: (n: number) => Uint8Array;
}

export interface DigestResult {
  gated: boolean;
  // Which gate stage fired; null when none did or the gate was not applied.
  via?: "keyword" | "semantic" | null;
  text: string;
  sheet_id: string | null;
  frames: SheetFrame[];
  chars: number;
}

const EMPTY: DigestResult = { gated: false, text: "", sheet_id: null, frames: [], chars: 0 };

export async function buildDigest(db: Database, paths: Paths, config: Config, input: DigestInput): Promise<DigestResult> {
  const harness = input.harness ?? "cli";
  const keyword = gate(input.prompt);
  const applyGate = input.gate ?? (harness !== "cli" && harness !== "mcp");
  let fired = keyword.fires;
  let via: "keyword" | "semantic" | null = fired ? "keyword" : null;
  if (!fired && input.via === "semantic") {
    fired = true;
    via = "semantic";
  } else if (!fired && applyGate && keyword.reason === "none" && input.embed) {
    if ((await semanticGate(db, input.prompt, input.embed))?.fires) {
      fired = true;
      via = "semantic";
    }
  }
  if (applyGate && !fired) return { ...EMPTY };

  const max = Math.min(7, Math.max(3, Math.round(input.max ?? config.digest.max)));
  const tokens = buildQuery(db, input.prompt, input.cwd);
  const hits = tokens.length ? await search(db, paths, tokens.join(" "), { limit: max * 4 }) : [];
  const picked: Raw[] = hits.filter((h) => h.score >= config.digest.min_score && existsSync(h.path)).slice(0, max);
  // Nobody asked a hook for a sheet, so pinned "general taste" never stands in when no frame is close.
  const silent = applyGate && picked.length === 0 && keyword.reason !== "forced";
  if (picked.length < 3 && !silent) {
    picked.push(...pinnedFill(db, paths, new Set(picked.map((p) => p.uid)), max - picked.length).filter((r) => existsSync(r.path)));
  }
  if (picked.length === 0) return { gated: fired, via, text: "", sheet_id: null, frames: [], chars: 0 };

  const now = input.now ?? new Date();
  const patch = readLibraryPatch(paths) ?? computePatch(db, { now });
  const all: SheetFrame[] = picked.map((p) => ({
    uid: p.uid,
    title: p.title,
    type: p.type,
    mood: p.mood,
    palette: p.palette,
    why: p.why,
    path: p.path,
    image: imageFor(paths, basename(p.path, ".md")),
    score: p.score,
  }));
  const head = config.digest.store_task_head ? taskHeadOf(input.prompt) : "";

  // Ids carry a four letter random suffix; two sheets in the same second can collide, so a taken id is redrawn.
  let sheetId = "";
  let text = "";
  let kept = all;
  for (let attempt = 0; ; attempt++) {
    sheetId = newSheetId(now, input.random);
    text = renderSheet({ sheetId, taskHead: head || null, frames: all, patch, library: paths.library });
    kept = all.slice(0, text.split("\n").filter((l) => /^\d\. /.test(l)).length);
    if (!input.save) break;
    try {
      saveSheet(
        paths,
        db,
        {
          sheet: sheetId,
          harness,
          event: input.event ?? "manual",
          session: input.session,
          cwd: input.cwd,
          task_head: head || undefined,
          created_at: isoLocal(now),
          frames: kept.map((f) => f.uid),
          scores: kept.map((f) => f.score),
          chars: text.length,
        },
        text,
      );
      break;
    } catch (e) {
      if (!(e instanceof SheetExistsError) || attempt >= 8) throw e;
    }
  }
  if (input.save) emit(paths, "digest", { gated: fired, injected: true, chars: text.length, harness });
  return { gated: fired, via, text, sheet_id: sheetId, frames: kept, chars: text.length };
}
