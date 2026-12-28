import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { applyStripOps, ensureStrip, readStrip, stripPath, stripSlug } from "./edit.ts";
import { CliError, EXIT } from "./errors.ts";
import { updateFrameFile } from "./frame.ts";
import { stringifyDoc } from "./frontmatter.ts";
import { writeFileAtomic, writeFileExclusive } from "./fsutil.ts";
import { isoLocal, slugify } from "./ids.ts";
import { listStripFiles } from "./library.ts";
import { applyDaemonPatch } from "./merge.ts";
import { PATCH_END, PATCH_START, computePatch, renderPatchBlock, spliceStripBody } from "./patch.ts";
import { stripsDir, type Paths } from "./paths.ts";
import { STRIP_KEY_ORDER, type FM } from "./schema.ts";

export const MIN_MEMBERS = 4;
export const JACCARD_LIMIT = 0.6;
export const MAX_AUTO_STRIPS = 8;
const RUNAWAY_SHARE = 0.6;

export interface TermFrame {
  uid: string;
  terms: readonly string[];
  // The terms that are mood words. A group is cut from two mood words or from two other tags, never one of each.
  light?: readonly string[];
}

export interface Candidate {
  terms: [string, string];
  members: string[];
}

const jaccard = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
};

// Tag or mood pairs that at least four frames share, strongest first, near-duplicates dropped (PRD 5.6).
export function findCandidates(frames: readonly TermFrame[], opts: { max?: number } = {}): Candidate[] {
  const df = new Map<string, number>();
  for (const f of frames) for (const t of new Set(f.terms)) df.set(t, (df.get(t) ?? 0) + 1);
  const lightTerms = new Set(frames.flatMap((f) => f.light ?? []));
  const tooCommon = frames.length >= 20 ? frames.length * RUNAWAY_SHARE : Infinity;
  const pairs = new Map<string, string[]>();
  for (const f of frames) {
    const terms = [...new Set(f.terms)].filter((t) => (df.get(t) ?? 0) >= MIN_MEMBERS && (df.get(t) ?? 0) <= tooCommon).sort();
    for (let i = 0; i < terms.length; i++) {
      for (let j = i + 1; j < terms.length; j++) {
        if (lightTerms.has(terms[i]!) !== lightTerms.has(terms[j]!)) continue;
        const key = `${terms[i]}\u0000${terms[j]}`;
        const list = pairs.get(key);
        if (list) list.push(f.uid);
        else pairs.set(key, [f.uid]);
      }
    }
  }
  const ranked = [...pairs.entries()]
    .filter(([, m]) => m.length >= MIN_MEMBERS)
    .map(([key, members]) => {
      const [a, b] = key.split("\u0000") as [string, string];
      return { terms: [a, b] as [string, string], members, spread: (df.get(a) ?? 0) + (df.get(b) ?? 0) };
    })
    .sort((x, y) => y.members.length - x.members.length || x.spread - y.spread || (x.terms.join() < y.terms.join() ? -1 : 1));
  const accepted: Array<Candidate & { set: Set<string> }> = [];
  for (const c of ranked) {
    if (accepted.length >= (opts.max ?? MAX_AUTO_STRIPS)) break;
    const set = new Set(c.members);
    if (accepted.some((a) => jaccard(a.set, set) >= JACCARD_LIMIT)) continue;
    accepted.push({ terms: c.terms, members: c.members, set });
  }
  return accepted.map(({ terms, members }) => ({ terms, members }));
}

export const titleOf = (c: Pick<Candidate, "terms">): string => `${c.terms[0]} and ${c.terms[1]}`;

export interface FixerOptions {
  // Words the group's title already says.
  exclude?: ReadonlySet<string>;
  // Terms the owner has used as tags: named first.
  owner?: ReadonlySet<string>;
  // Mood words: named last, since the title is usually made of two of them.
  light?: ReadonlySet<string>;
}

// What else the members share: owner words first, then other tags, then mood words; a term only one member carries says nothing.
export function fixerFor(memberTerms: ReadonlyArray<readonly string[]>, opts: FixerOptions = {}): string {
  const counts = new Map<string, number>();
  for (const terms of memberTerms) for (const t of new Set(terms)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tier = (t: string) => (opts.owner?.has(t) ? 0 : opts.light?.has(t) ? 2 : 1);
  return [...counts.entries()]
    .filter(([t, n]) => !opts.exclude?.has(t) && (n >= 2 || memberTerms.length < 2))
    .sort((a, b) => tier(a[0]) - tier(b[0]) || b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 3)
    .map(([t]) => t)
    .join(", ");
}

const parseList = (v: string | null): string[] => {
  if (!v) return [];
  try {
    const x: unknown = JSON.parse(v);
    return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
};

export interface CutReport {
  created: string[];
  updated: string[];
  retired: string[];
}

interface FrameRow {
  uid: string;
  path: string;
  tags: string | null;
  mood: string | null;
  strips: string | null;
  tags_owner?: string | null;
  not_this?: number | null;
}

// Frames the owner steered away from (tagged avoid, or marked not this twice) never shape an automatic group or show as its face.
const steeredAway = (f: FrameRow): boolean => (f.not_this ?? 0) >= 2 || parseList(f.tags_owner ?? null).includes("avoid");

function ownerTerms(db: Database): Set<string> {
  try {
    return new Set((db.query("SELECT term FROM vocab WHERE owner > 0").all() as Array<{ term: string }>).map((r) => r.term));
  } catch {
    return new Set();
  }
}

function writeStripFile(paths: Paths, fm: FM, body: string): void {
  writeFileAtomic(stripPath(paths, String(fm.slug)), stringifyDoc(fm, body, STRIP_KEY_ORDER));
}

function removeSlug(paths: Paths, rel: string, slug: string): void {
  updateFrameFile(join(paths.library, rel), (doc) => {
    const next = (doc.fm.strips ?? []).filter((s: string) => s !== slug);
    if (next.length) doc.fm.strips = next;
    else delete doc.fm.strips;
  });
}

// The two terms an automatic group was cut from; a group without a rule still says them in its title.
function ruleTerms(fm: FM): string[] {
  const rule = (fm.rule ?? {}) as { tags_any?: unknown; mood_any?: unknown };
  const terms = [rule.tags_any, rule.mood_any].flatMap((v) => (Array.isArray(v) ? (v as string[]) : []));
  return terms.length ? terms : String(fm.title ?? "").split(" and ");
}

// Cuts auto strips from tag and mood pairs. A group stays where it is, under its name, while four frames still fit its rule, and
// new groups only fill free places. Owner strips are never touched; a pinned strip never loses a member.
export function cutStrips(db: Database, paths: Paths, now = new Date()): CutReport {
  const every = db.query("SELECT uid, path, tags, mood, strips, tags_owner, not_this FROM frames").all() as FrameRow[];
  const frames = every.filter((f) => !steeredAway(f));
  const byUid = new Map(frames.map((f) => [f.uid, f]));
  const termsOf = new Map<string, string[]>();
  const lightOf = new Map<string, string[]>();
  const lightTerms = new Set<string>();
  for (const f of frames) {
    const mood = parseList(f.mood);
    for (const m of mood) lightTerms.add(m);
    lightOf.set(f.uid, mood);
    termsOf.set(f.uid, [...new Set([...parseList(f.tags), ...mood])]);
  }
  const owner = ownerTerms(db);
  // A term belongs to `tags_any` when most members carry it as a tag, otherwise to `mood_any`.
  const asTag = (term: string, members: readonly string[]): boolean => members.filter((u) => parseList(byUid.get(u)!.tags).includes(term)).length * 2 >= members.length;
  const fixerOf = (members: readonly string[], terms: readonly string[]): string =>
    fixerFor(members.map((u) => termsOf.get(u)!), { exclude: new Set(terms), owner, light: lightTerms }) || terms.join(", ");

  const existing = new Map<string, { fm: FM; body: string }>();
  for (const name of listStripFiles(paths)) {
    const slug = name.replace(/\.md$/, "");
    const s = readStrip(paths, slug);
    if (s) existing.set(slug, s);
  }

  mkdirSync(stripsDir(paths), { recursive: true });
  const report: CutReport = { created: [], updated: [], retired: [] };
  const taken: Array<Set<string>> = [];
  let unpinned = 0;

  const assign = (slug: string, members: ReadonlySet<string>, keepOthers: boolean): void => {
    for (const uid of members) {
      const row = byUid.get(uid)!;
      if (!parseList(row.strips).includes(slug)) applyDaemonPatch(join(paths.library, row.path), { strips: [slug] });
    }
    if (keepOthers) return;
    for (const row of every) if (!members.has(row.uid) && parseList(row.strips).includes(slug)) removeSlug(paths, row.path, slug);
  };

  for (const [slug, s] of existing) {
    if (s.fm.by !== "auto") continue;
    const terms = ruleTerms(s.fm);
    const fit = frames.filter((f) => terms.every((t) => termsOf.get(f.uid)!.includes(t))).map((f) => f.uid);
    // A group switched off for the cloud keeps its members too: losing one, or the file, would let it be sent.
    const held = s.fm.pinned === true || s.fm.cloud === "off";
    if (!held && fit.length < MIN_MEMBERS) {
      for (const row of every) if (parseList(row.strips).includes(slug)) removeSlug(paths, row.path, slug);
      rmSync(stripPath(paths, slug), { force: true });
      report.retired.push(slug);
      continue;
    }
    if (s.fm.pinned !== true) unpinned++;
    taken.push(new Set(fit));
    const fixer = fit.length ? fixerOf(fit, terms) : String(s.fm.fixer ?? "");
    if (fit.length && s.fm.fixer !== fixer) {
      writeStripFile(paths, { ...s.fm, fixer }, s.body);
      report.updated.push(slug);
    }
    assign(slug, new Set(fit), held);
  }

  const candidates = findCandidates(
    frames.map((f) => ({ uid: f.uid, terms: termsOf.get(f.uid)!, light: lightOf.get(f.uid)! })),
    { max: Infinity },
  );
  let order = Math.max(-1, ...[...existing.values()].map((s) => Number(s.fm.order) || 0));
  for (const c of candidates) {
    if (unpinned >= MAX_AUTO_STRIPS) break;
    const title = titleOf(c);
    const slug = slugify(title, 40);
    const members = new Set(c.members);
    if (existing.has(slug) || taken.some((t) => jaccard(t, members) >= JACCARD_LIMIT)) continue;
    const rule = { tags_any: c.terms.filter((t) => asTag(t, c.members)), mood_any: c.terms.filter((t) => !asTag(t, c.members)) };
    const fm: FM = { lightwell: 1, slug, title, pinned: false, order: order + 1, by: "auto", fixer: fixerOf(c.members, c.terms), rule, created_at: isoLocal(now) };
    if (!writeFileExclusive(stripPath(paths, slug), stringifyDoc(fm, "", STRIP_KEY_ORDER))) continue;
    order++;
    unpinned++;
    taken.push(members);
    report.created.push(slug);
    assign(slug, members, false);
  }
  return report;
}

export interface StripInfo {
  slug: string;
  title: string;
  pinned: boolean;
  order: number;
  by: string;
  fixer: string | null;
  intro: string;
  patch: string | null;
  path: string;
  cloud: "on" | "off" | null;
}

// The owner's introduction is the body without the generated patch block.
export function splitStripBody(body: string): { intro: string; patch: string | null } {
  const s = body.indexOf(PATCH_START);
  const e = body.indexOf(PATCH_END);
  if (s === -1 || e === -1 || e < s) return { intro: body.trim(), patch: null };
  const head = body.slice(0, s).replace(/\n*##\s*Patch\s*\n*$/i, "").trim();
  return { intro: head, patch: body.slice(s, e + PATCH_END.length) };
}

export function stripInfo(slug: string, fm: FM, body: string): StripInfo {
  const { intro, patch } = splitStripBody(body);
  return { slug, title: String(fm.title ?? slug), pinned: fm.pinned === true, order: Number(fm.order) || 0, by: String(fm.by ?? "owner"), fixer: (fm.fixer as string | null) ?? null, intro, patch, path: `strips/${slug}.md`, cloud: fm.cloud === "on" || fm.cloud === "off" ? fm.cloud : null };
}

export function listStripInfos(paths: Paths): StripInfo[] {
  const out: StripInfo[] = [];
  for (const name of listStripFiles(paths)) {
    const slug = name.replace(/\.md$/, "");
    const s = readStrip(paths, slug);
    if (s) out.push(stripInfo(slug, s.fm, s.body));
  }
  return out.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order || (a.slug < b.slug ? -1 : 1));
}

export interface StripEdit {
  title?: string;
  pinned?: boolean;
  order?: number;
  fixer?: string | null;
  intro?: string;
  cloud?: "on" | "off" | null;
}

const clean = (s: string, max: number) => s.replace(/[\r\n]+/g, " ").trim().slice(0, max);
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

function checkFixer(v: string | null | undefined): string | null | undefined {
  if (v === undefined || v === null) return v;
  const t = clean(v, 200);
  if (wordCount(t) > 10) throw new CliError(EXIT.usage, "a fixer note is at most 10 words");
  return t || null;
}

export function createStrip(paths: Paths, input: StripEdit & { title: string }, now = new Date()): StripInfo {
  const title = clean(input.title, 80);
  const slug = stripSlug(title);
  if (existsSync(stripPath(paths, slug))) throw new CliError(EXIT.conflict, `a group called '${slug}' already exists`);
  mkdirSync(stripsDir(paths), { recursive: true });
  ensureStrip(paths, slug, title, now);
  return updateStrip(paths, slug, { ...input, title });
}

export function updateStrip(paths: Paths, slug: string, edit: StripEdit): StripInfo {
  const s = readStrip(paths, slug);
  if (!s) throw new CliError(EXIT.notFound, `no group '${slug}'`);
  const fm = { ...s.fm };
  let body = s.body;
  if (edit.title !== undefined) {
    const t = clean(edit.title, 80);
    if (!t) throw new CliError(EXIT.usage, "title cannot be empty");
    fm.title = t;
  }
  const fixer = checkFixer(edit.fixer);
  if (fixer !== undefined) fm.fixer = fixer;
  if (edit.cloud === null) delete fm.cloud;
  else if (edit.cloud !== undefined) fm.cloud = edit.cloud;
  if (edit.pinned !== undefined) {
    // A newly pinned group joins the end of the ledge unless the caller says where.
    if (edit.pinned && fm.pinned !== true && edit.order === undefined) fm.order = Math.max(-1, ...listStripInfos(paths).map((i) => i.order)) + 1;
    fm.pinned = edit.pinned;
  }
  if (edit.order !== undefined) {
    if (!Number.isInteger(edit.order)) throw new CliError(EXIT.usage, "order must be an integer");
    fm.order = edit.order;
  }
  if (edit.intro !== undefined) {
    const { patch } = splitStripBody(body);
    const intro = edit.intro.trim();
    body = (intro ? intro + "\n" : "") + (patch ? `${intro ? "\n" : ""}## Patch\n${patch}\n` : "");
  }
  writeStripFile(paths, fm, body);
  return stripInfo(slug, fm, body);
}

// Sets the exact membership of a group. Frames the owner takes out remember it, so enrichment does not put them back.
export function setMembers(db: Database, paths: Paths, slug: string, uids: readonly string[]): { added: number; removed: number } {
  if (!readStrip(paths, slug)) throw new CliError(EXIT.notFound, `no group '${slug}'`);
  const want = new Set(uids);
  const rows = db.query("SELECT uid, path, strips FROM frames").all() as FrameRow[];
  const known = new Set(rows.map((r) => r.uid));
  for (const u of want) if (!known.has(u)) throw new CliError(EXIT.notFound, `no frame ${u}`);
  let added = 0;
  let removed = 0;
  for (const r of rows) {
    const has = parseList(r.strips).includes(slug);
    if (want.has(r.uid) === has) continue;
    updateFrameFile(join(paths.library, r.path), (doc) => applyStripOps(doc.fm, [{ op: want.has(r.uid) ? "add" : "remove", slug }]));
    if (want.has(r.uid)) added++;
    else removed++;
  }
  return { added, removed };
}

// Regenerates the `## Patch` block of every pinned group from its members. The owner's text is left alone.
export function writeStripPatches(db: Database, paths: Paths, now = new Date()): number {
  let changed = 0;
  for (const info of listStripInfos(paths)) {
    if (!info.pinned) continue;
    const file = stripPath(paths, info.slug);
    const raw = readFileSync(file, "utf8");
    const s = readStrip(paths, info.slug);
    if (!s) continue;
    const block = renderPatchBlock(computePatch(db, { strip: info.slug, now }));
    const next = stringifyDoc(s.fm, spliceStripBody(s.body, block), STRIP_KEY_ORDER);
    if (next !== raw) {
      writeFileAtomic(file, next);
      changed++;
    }
  }
  return changed;
}
