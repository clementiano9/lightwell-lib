import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CliError, EXIT } from "./errors.ts";
import { updateFrameFile } from "./frame.ts";
import { parseDoc, stringifyDoc } from "./frontmatter.ts";
import { writeFileAtomic, writeFileExclusive } from "./fsutil.ts";
import { isoLocal, slugify } from "./ids.ts";
import { stripsDir, type Paths } from "./paths.ts";
import { MAX_TAGS, STRIP_KEY_ORDER, type FM } from "./schema.ts";
import { composeTags, isValidTag, normalizeTag } from "./vocabulary.ts";

export interface TagOp {
  op: "add" | "remove";
  tag: string;
}

const dropEmpty = (fm: FM, key: string) => {
  const v = fm[key];
  if (v === undefined || v === null || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0)) delete fm[key];
};

export function setNote(fm: FM, text: string): void {
  const t = text.trim().slice(0, 2000);
  if (t) fm.note = t;
  else delete fm.note;
}

// Owner tags come first and always win a slot; the owner can never hold more than MAX_TAGS.
export function applyTagOps(fm: FM, ops: readonly TagOp[]): void {
  let owner: string[] = [...(fm.tags_owner ?? [])];
  let tags: string[] = [...(fm.tags ?? [])];
  const removed: string[] = [...(fm.tags_removed ?? [])];
  const why: Record<string, string> = { ...(fm.tags_why ?? {}) };

  for (const { op, tag: raw } of ops) {
    const tag = normalizeTag(raw);
    if (!isValidTag(tag)) throw new CliError(EXIT.usage, `'${raw}' is not a usable tag (1 to 3 words, at most 40 characters)`);
    if (op === "add") {
      if (!owner.includes(tag)) {
        if (owner.length >= MAX_TAGS) throw new CliError(EXIT.conflict, `all ${MAX_TAGS} tags are already yours; remove one before adding '${tag}'`);
        owner.push(tag);
      }
      const i = removed.indexOf(tag);
      if (i !== -1) removed.splice(i, 1);
      delete why[tag];
    } else if (owner.includes(tag)) {
      owner = owner.filter((t) => t !== tag);
      tags = tags.filter((t) => t !== tag);
    } else if (tags.includes(tag)) {
      tags = tags.filter((t) => t !== tag);
      delete why[tag];
      if (!removed.includes(tag)) removed.push(tag);
    }
  }
  const final = composeTags(owner, tags.filter((t) => !owner.includes(t)));
  fm.tags = final;
  fm.tags_owner = owner;
  fm.tags_removed = removed;
  for (const k of Object.keys(why)) if (!final.includes(k)) delete why[k];
  fm.tags_why = why;
  for (const k of ["tags", "tags_owner", "tags_removed", "tags_why"]) dropEmpty(fm, k);
}

export interface StripOp {
  op: "add" | "remove";
  slug: string;
}

export function stripSlug(name: string): string {
  const slug = slugify(name, 40);
  if (!slug) throw new CliError(EXIT.usage, `'${name}' is not a usable strip name`);
  return slug;
}

export function applyStripOps(fm: FM, ops: readonly StripOp[]): void {
  const strips: string[] = [...(fm.strips ?? [])];
  const removed: string[] = [...(fm.strips_removed ?? [])];
  for (const { op, slug } of ops) {
    if (op === "add") {
      if (!strips.includes(slug)) strips.push(slug);
      const i = removed.indexOf(slug);
      if (i !== -1) removed.splice(i, 1);
    } else {
      const i = strips.indexOf(slug);
      if (i !== -1) {
        strips.splice(i, 1);
        if (!removed.includes(slug)) removed.push(slug);
      }
    }
  }
  fm.strips = strips;
  fm.strips_removed = removed;
  dropEmpty(fm, "strips");
  dropEmpty(fm, "strips_removed");
}

export function applyFeedback(fm: FM, verdict: "used" | "not_this", now: Date): void {
  const f = { used: 0, not_this: 0, last: null as string | null, ...(fm.feedback ?? {}) };
  f[verdict] += 1;
  f.last = isoLocal(now);
  fm.feedback = f;
}

export function editFrameFile(file: string, mutate: (fm: FM) => void): FM {
  return updateFrameFile(file, (doc) => mutate(doc.fm)).fm;
}

export interface StripFile {
  fm: FM;
  body: string;
}

export function stripPath(paths: Paths, slug: string): string {
  return join(stripsDir(paths), `${slug}.md`);
}

export function readStrip(paths: Paths, slug: string): StripFile | null {
  try {
    const { data, body } = parseDoc(readFileSync(stripPath(paths, slug), "utf8"));
    const fm = data as FM;
    // YAML reads a plain on or off as a boolean.
    if (typeof fm.cloud === "boolean") fm.cloud = fm.cloud ? "on" : "off";
    return { fm, body };
  } catch {
    return null;
  }
}

function maxStripOrder(paths: Paths): number {
  let max = -1;
  try {
    for (const f of readdirSync(stripsDir(paths))) {
      if (!f.endsWith(".md") || f.startsWith(".")) continue;
      const order = Number(readStrip(paths, f.slice(0, -3))?.fm.order);
      if (Number.isInteger(order) && order > max) max = order;
    }
  } catch {
    /* no strips yet */
  }
  return max;
}

// Creates strips/<slug>.md if it does not exist. An existing strip is never touched.
export function ensureStrip(paths: Paths, slug: string, title: string, now = new Date()): boolean {
  if (existsSync(stripPath(paths, slug))) return false;
  const fm: FM = {
    lightwell: 1,
    slug,
    title: title.trim() || slug,
    pinned: false,
    order: maxStripOrder(paths) + 1,
    by: "owner",
    fixer: null,
    created_at: isoLocal(now),
  };
  return writeFileExclusive(stripPath(paths, slug), stringifyDoc(fm, "", STRIP_KEY_ORDER));
}

export function pinStrip(paths: Paths, slug: string, opts: { order?: number; off?: boolean } = {}, now = new Date()): FM {
  const created = ensureStrip(paths, slug, slug.replace(/-/g, " "), now);
  const strip = readStrip(paths, slug)!;
  const fm = strip.fm;
  if (opts.off) fm.pinned = false;
  else {
    const wasPinned = fm.pinned === true;
    fm.pinned = true;
    if (opts.order !== undefined) fm.order = opts.order;
    else if (!wasPinned && !created) fm.order = maxStripOrder(paths) + 1;
  }
  writeFileAtomic(stripPath(paths, slug), stringifyDoc(fm, strip.body, STRIP_KEY_ORDER));
  return fm;
}
