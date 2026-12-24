import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_TAGS, laneOf } from "../../core/schema.ts";
import { isValidTag, normalizeTag, ownerVocabulary } from "../../core/vocabulary.ts";
import type { LabelCandidate, StageDef } from "../context.ts";

export interface TagStats {
  frames: number;
  countWith(tag: string): number;
}

export interface TagInput {
  owner: readonly string[];
  removed: readonly string[];
  vocabulary: ReadonlySet<string>;
  mood: readonly string[];
  labels: readonly LabelCandidate[];
  largeType: boolean;
  wordmark: boolean;
  ytTags: readonly string[];
  title: string;
  ocr: string;
  url: string;
  stats: TagStats;
  max?: number;
}

export interface TagResult {
  tags: string[];
  auto: string[];
  why: Record<string, string>;
  rejected: Array<{ tag: string; reason: string }>;
}

const WEIGHT = { vocabulary: 1.0, label: 0.8, bigType: 0.5, video: 0.4 } as const;
// Vision labels may supply this many automatic tags to a frame.
const LABEL_TAGS = 3;
const RUNAWAY_SHARE = 0.4;
const RUNAWAY_MIN_FRAMES = 50;
const LEAK = /as an ai|here are|i cannot|sure,/i;
// Classifier labels that restate the kind of frame (a screenshot is labelled "screenshot") or are top-level scaffolding of the
// taxonomy ("machine", "consumer electronics"). They say nothing about the look, so they are never offered as automatic tags.
// An owner word that happens to match one still works through the vocabulary.
export const NOT_A_LOOK = new Set([
  "screenshot", "image", "photo", "photograph", "picture", "video", "audio", "web page", "website",
  "document", "machine", "consumer electronics", "electronics", "structure", "material", "adult", "text", "font", "rectangle",
]);

interface Candidate {
  score: number;
  why: string;
}

// Automatic tags that design tags replace: Apple's photo labels ("hamburger"), the big-type guesses, vocabulary words that only
// matched text in the image ("light"), and tags from an earlier cloud run.
export const isReplaceable = (why: unknown): boolean =>
  laneOf(why) !== null || (typeof why === "string" && /^(vision label: |large type in|one large word|cloud suggestion|your word in (text seen|vision label))/.test(why));

const clipWhy = (s: string) => (s.length <= 60 ? s : s.slice(0, 57) + "...");
const words = (s: string): string[] => s.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];

// Every 1 to 3 word phrase of a text, so a vocabulary term can be looked up without one regex per term.
function phrases(s: string): Set<string> {
  const w = words(s);
  const out = new Set<string>();
  for (let i = 0; i < w.length; i++) for (let n = 1; n <= 3 && i + n <= w.length; n++) out.add(w.slice(i, i + n).join(" "));
  return out;
}

export function rejectReason(raw: string, stats: TagStats): string | null {
  const tag = normalizeTag(raw);
  if (!isValidTag(tag)) return "shape";
  if (tag.includes(":") || /\btag\b/i.test(tag) || LEAK.test(raw)) return "leak";
  if (stats.frames >= RUNAWAY_MIN_FRAMES && stats.countWith(tag) / stats.frames > RUNAWAY_SHARE) return "runaway";
  return null;
}

// PRD 5.11: score candidates, reject leaks and runaway terms, keep owner tags first, fill to 7.
// A mood word is already said by `mood`, so it is never an automatic tag as well (Step 8, owner decision).
export function mergeTags(input: TagInput): TagResult {
  const owner = input.owner.map(normalizeTag);
  const removed = new Set(input.removed.map(normalizeTag));
  const moodWords = new Set(input.mood.map(normalizeTag));
  const cands = new Map<string, Candidate>();
  const rejected: TagResult["rejected"] = [];
  const offer = (raw: string, score: number, why: string): boolean => {
    const tag = normalizeTag(raw.replace(/_/g, " "));
    if (!tag) return false;
    if (moodWords.has(tag)) {
      rejected.push({ tag, reason: "mood" });
      return false;
    }
    const reason = rejectReason(raw.replace(/_/g, " "), input.stats);
    if (reason) {
      rejected.push({ tag, reason });
      return false;
    }
    const old = cands.get(tag);
    if (!old || score > old.score) cands.set(tag, { score, why: clipWhy(why) });
    return true;
  };

  const sources: Array<[string, string]> = [
    ["title", input.title],
    ["text seen", input.ocr],
    ["url", input.url],
    ["vision label", input.labels.map((l) => l.label.replace(/_/g, " ")).join(" . ")],
  ];
  const found = sources.map(([name, text]) => [name, phrases(text)] as const);
  for (const term of input.vocabulary) {
    const t = normalizeTag(term);
    const hit = found.find(([, set]) => set.has(t));
    if (hit) offer(t, WEIGHT.vocabulary, `your word in ${hit[0]}`);
  }
  // The classifier lists a branch of its taxonomy at one confidence, root first ("animal, insect, ladybug"): among equals the
  // later, more specific word wins. Only the best few that survive the stoplist and the mood test become tags.
  let fromLabels = 0;
  const byConfidence = input.labels.map((l, i) => ({ l, i })).sort((a, b) => b.l.conf - a.l.conf || b.i - a.i);
  for (const { l } of byConfidence) {
    const name = l.label.replace(/_/g, " ").trim().toLowerCase();
    if (NOT_A_LOOK.has(name)) {
      rejected.push({ tag: name, reason: "generic" });
      continue;
    }
    const tag = normalizeTag(name);
    if (fromLabels >= LABEL_TAGS || cands.has(tag) || owner.includes(tag) || removed.has(tag)) continue;
    if (offer(l.label, WEIGHT.label * l.conf, `vision label: ${name} ${l.conf.toFixed(2)}`)) fromLabels++;
  }
  if (input.largeType) offer("large type", WEIGHT.bigType, "large type in the image");
  if (input.wordmark) offer("wordmark", WEIGHT.bigType, "one large word in the image");
  for (const t of input.ytTags) if (words(t).length <= 2) offer(t, WEIGHT.video, "video tag");

  const ranked = [...cands.entries()]
    .filter(([tag]) => !owner.includes(tag) && !removed.has(tag))
    .sort((a, b) => b[1].score - a[1].score || (a[0] < b[0] ? -1 : 1));
  const slots = Math.max(0, (input.max ?? MAX_TAGS) - owner.length);
  const picked = ranked.slice(0, slots);
  const auto = picked.map(([tag]) => tag);
  const why = Object.fromEntries(picked.map(([tag, c]) => [tag, c.why]));
  return { tags: [...owner, ...auto].slice(0, input.max ?? MAX_TAGS), auto, why, rejected };
}

export function libraryStats(ctx: Parameters<StageDef["run"]>[0]): TagStats {
  const frames = (ctx.db.query("SELECT count(*) AS n FROM frames").get() as { n: number }).n;
  let counts: Map<string, number> | null = null;
  return {
    frames,
    countWith(tag) {
      if (!counts) {
        counts = new Map();
        const rows = ctx.db.query("SELECT j.value AS t, count(*) AS n FROM frames, json_each(frames.tags) j GROUP BY j.value").all() as Array<{ t: string; n: number }>;
        for (const r of rows) counts.set(r.t, r.n);
      }
      return counts.get(tag) ?? 0;
    },
  };
}

function savedYtTags(ctx: Parameters<StageDef["run"]>[0]): string[] {
  if (ctx.scratch.ytTags) return ctx.scratch.ytTags;
  const f = join(ctx.tmpDir, "meta.json");
  if (!existsSync(f)) return [];
  try {
    const raw = JSON.parse(readFileSync(f, "utf8")) as { ytTags?: unknown };
    return Array.isArray(raw.ytTags) ? raw.ytTags.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

export const tags: StageDef = {
  name: "tags",
  timeoutMs: 10_000,
  uses: ["meta", "palette", "ocr", "labels"],
  scratchFrom: ["ocr", "labels"],
  async run(ctx) {
    const fm = ctx.fm;
    const mood: string[] = Array.isArray(fm.mood) ? fm.mood : [];
    const owner: string[] = fm.tags_owner ?? [];
    const vocabulary = ownerVocabulary(ctx.db);
    for (const t of [...owner, ...mood]) vocabulary.add(t);
    const result = mergeTags({
      owner,
      removed: fm.tags_removed ?? [],
      vocabulary,
      mood,
      labels: ctx.scratch.labels ?? [],
      largeType: ctx.scratch.largeType ?? false,
      wordmark: ctx.scratch.wordmark ?? false,
      ytTags: savedYtTags(ctx),
      title: String(fm.title ?? ""),
      ocr: ctx.scratch.ocrText ?? ctx.parts.text_seen,
      url: String(fm.source?.url ?? ""),
      stats: libraryStats(ctx),
    });
    // A local re-run keeps the design tags the cloud model already gave this frame.
    const had: Record<string, string> = fm.tags_why ?? {};
    const design = (Array.isArray(fm.tags) ? (fm.tags as string[]) : []).filter((t) => laneOf(had[t]) !== null);
    if (!design.length) return { status: "ok", patch: { tags: result.auto, tags_why: result.why } };
    const local = result.auto.filter((t) => !design.includes(t) && !isReplaceable(result.why[t]));
    const why = Object.fromEntries([...local.map((t) => [t, result.why[t]!]), ...design.map((t) => [t, had[t]!])]);
    return { status: "ok", patch: { tags: [...design, ...local], tags_why: why } };
  },
};
