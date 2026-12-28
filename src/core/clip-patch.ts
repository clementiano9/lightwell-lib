import { CliError, EXIT } from "./errors.ts";
import { applyStripOps, applyTagOps, setNote, stripSlug, type StripOp, type TagOp } from "./edit.ts";
import type { FrameDoc } from "./frame.ts";
import { isoLocal } from "./ids.ts";
import { MAX_OWNER_MOOD, MAX_PALETTE, type FM } from "./schema.ts";
import { isValidTag, normalizeTag } from "./vocabulary.ts";
import { moodFor } from "../enrich/light.ts";
import { paletteNames } from "../search/color.ts";

export interface ClipPatch {
  title?: string;
  note?: string | null;
  for?: string | null;
  context?: string | null;
  // null hands the field back to enrichment.
  mood?: string[] | null;
  palette?: string[] | null;
  tags_add?: string[];
  tags_remove?: string[];
  strips_add?: string[];
  strips_remove?: string[];
  cloud?: "on" | "off";
  opened?: boolean;
}

const KEYS = new Set(["title", "note", "for", "context", "mood", "palette", "tags_add", "tags_remove", "strips_add", "strips_remove", "cloud", "opened"]);
const bad = (m: string) => new CliError(EXIT.usage, m);

function strList(v: unknown, key: string): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw bad(`${key} must be a list of strings`);
  return v as string[];
}

function strOrNull(v: unknown, key: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v !== null && typeof v !== "string") throw bad(`${key} must be a string or null`);
  return v as string | null;
}

// `state` and every other daemon-owned key are refused rather than ignored, so a client bug is visible.
export function parseClipPatch(raw: unknown): ClipPatch {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw bad("body must be a JSON object");
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!KEYS.has(k)) throw bad(`'${k}' cannot be changed here`);
  const p: ClipPatch = {};
  if (o.title !== undefined) {
    if (typeof o.title !== "string" || o.title.trim() === "") throw bad("title must be a non-empty string");
    p.title = o.title.trim().slice(0, 120);
  }
  const note = strOrNull(o.note, "note");
  if (note !== undefined) p.note = note;
  const forProject = strOrNull(o.for, "for");
  if (forProject !== undefined) p.for = forProject;
  const context = strOrNull(o.context, "context");
  if (context !== undefined) p.context = context;
  if (o.mood !== undefined) {
    if (o.mood === null) p.mood = null;
    else {
      const words = [...new Set((strList(o.mood, "mood") ?? []).map(normalizeTag).filter(Boolean))];
      if (words.length > MAX_OWNER_MOOD || !words.every(isValidTag)) throw bad(`mood takes at most ${MAX_OWNER_MOOD} short words`);
      p.mood = words;
    }
  }
  if (o.palette !== undefined) {
    if (o.palette === null) p.palette = null;
    else {
      const hexes = [...new Set((strList(o.palette, "palette") ?? []).map((h) => h.toLowerCase()))];
      if (hexes.length > MAX_PALETTE || !hexes.every((h) => /^#[0-9a-f]{6}$/.test(h))) throw bad(`palette takes at most ${MAX_PALETTE} #rrggbb colours`);
      p.palette = hexes;
    }
  }
  for (const k of ["tags_add", "tags_remove", "strips_add", "strips_remove"] as const) {
    const v = strList(o[k], k);
    if (v !== undefined) p[k] = v;
  }
  if (o.cloud !== undefined) {
    if (o.cloud !== "on" && o.cloud !== "off") throw bad("cloud must be on or off");
    p.cloud = o.cloud;
  }
  if (o.opened !== undefined) {
    if (typeof o.opened !== "boolean") throw bad("opened must be true or false");
    p.opened = o.opened;
  }
  return p;
}

export function stripsNeeded(p: ClipPatch): Array<{ slug: string; title: string }> {
  return (p.strips_add ?? []).map((name) => ({ slug: stripSlug(name), title: name.trim() }));
}

function applyMood(fm: FM, mood: string[] | null): void {
  if (mood === null) {
    if (fm.mood_by !== "owner") return;
    delete fm.mood_by;
    if (fm.light) fm.mood = moodFor(fm.light);
    else delete fm.mood;
    return;
  }
  fm.mood = mood;
  fm.mood_by = "owner";
  // An owner's mood word is already said by `mood`, so it does not stay as an automatic tag too.
  const clash = (t: string) => mood.includes(t) && !(fm.tags_owner ?? []).includes(t);
  if (Array.isArray(fm.tags)) fm.tags = fm.tags.filter((t: string) => !clash(t));
  if (fm.tags && !fm.tags.length) delete fm.tags;
  for (const t of Object.keys(fm.tags_why ?? {})) if (clash(t)) delete fm.tags_why[t];
  if (fm.tags_why && !Object.keys(fm.tags_why).length) delete fm.tags_why;
}

function retitleBody(body: string, title: string): string {
  const lines = body.split("\n");
  const i = lines.findIndex((l) => l.trim() !== "");
  if (i !== -1 && /^# /.test(lines[i]!)) lines[i] = `# ${title}`;
  else lines.splice(0, 0, `# ${title}`, "");
  return lines.join("\n");
}

// Applies the owner's edit to a frame read from disk. Pure apart from `now`, so a retry after a conflict is safe.
export function applyClipPatch(doc: FrameDoc, p: ClipPatch, now: Date): void {
  const fm: FM = doc.fm;
  if (p.title !== undefined) {
    fm.title = p.title;
    fm.title_by = "owner";
    doc.body = retitleBody(doc.body, p.title);
  }
  if (p.note !== undefined) setNote(fm, p.note ?? "");
  if (p.for !== undefined) {
    const t = (p.for ?? "").trim().slice(0, 120);
    if (t) fm.for = t;
    else delete fm.for;
  }
  if (p.context !== undefined) {
    const t = (p.context ?? "").trim().slice(0, 300);
    fm.source = { url: null, app: null, ...(fm.source ?? {}), context: t || null };
  }
  const tagOps: TagOp[] = [
    ...(p.tags_remove ?? []).map((tag) => ({ op: "remove" as const, tag })),
    ...(p.tags_add ?? []).map((tag) => ({ op: "add" as const, tag })),
  ];
  if (tagOps.length) applyTagOps(fm, tagOps);
  if (p.mood !== undefined) applyMood(fm, p.mood);
  if (p.palette === null) {
    // The automatic colours come from the image, so restorePalette() reads them again after this write.
    if (fm.palette_by === "owner") for (const k of ["palette", "palette_names", "palette_by"]) delete fm[k];
  } else if (p.palette !== undefined) {
    fm.palette = p.palette;
    fm.palette_names = paletteNames(p.palette);
    fm.palette_by = "owner";
  }
  const stripOps: StripOp[] = [
    ...(p.strips_remove ?? []).map((n) => ({ op: "remove" as const, slug: stripSlug(n) })),
    ...(p.strips_add ?? []).map((n) => ({ op: "add" as const, slug: stripSlug(n) })),
  ];
  if (stripOps.length) applyStripOps(fm, stripOps);
  if (p.cloud !== undefined) {
    if (p.cloud === "off" || fm.cloud === "off") fm.cloud = p.cloud;
    // Off is also the default, so the owner's own stop is marked: it wins over a group that always sends.
    if (p.cloud === "off") fm.cloud_by = "owner";
    else delete fm.cloud_by;
  }
  if (p.opened === true) {
    const seen = { opened: 0, last_opened: null as string | null, ...(fm.seen ?? {}) };
    seen.opened += 1;
    seen.last_opened = isoLocal(now);
    fm.seen = seen;
  }
}
