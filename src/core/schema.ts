export const SCHEMA_VERSION = 1;
export const ENRICH_VERSION = 1;
export const MAX_TAGS = 7;
export const MAX_OWNER_MOOD = 4;
export const MAX_PALETTE = 6;
export const TAG_LANES = ["category", "subcategory", "style", "typography", "material", "layout", "subject"] as const;
export type TagLane = (typeof TAG_LANES)[number];

// tags_why records a design tag as "<lane>: <what was seen>", or "<lane>, from <model>" when nothing was said (all older frames).
export function laneOf(why: unknown): TagLane | null {
  const lane = typeof why === "string" ? /^(\w+)(?:, from |: )/.exec(why)?.[1] : undefined;
  return TAG_LANES.find((l) => l === lane) ?? null;
}

// The reason as a person reads it; the file keeps the lane, which re-tagging needs.
export function readableWhy(why: string): string {
  const lane = laneOf(why);
  if (!lane) return why.startsWith("cloud suggestion") ? "Claude suggested this" : why;
  return why.startsWith(`${lane}: `) ? why.slice(lane.length + 2) : `Claude chose this as the ${lane}`;
}

// The closed list of distinctive type: the cloud stage chooses from it and the style guide reads it.
export const TYPOGRAPHY = ["serif display", "monospace", "pixel type", "script", "hand lettering", "condensed", "oversized type", "rounded type"];

export const FRAME_TYPES = ["image", "screenshot", "page", "video", "audio", "voice", "text", "file", "prompt"] as const;
export type FrameType = (typeof FRAME_TYPES)[number];
export const FRAME_STATES = ["latent", "developing", "fixed", "failed"] as const;
export const CAPTURED_VIA = ["hotkey", "extension", "cli", "drop", "phone", "raycast", "finder", "import", "mcp"] as const;
export type CapturedVia = (typeof CAPTURED_VIA)[number];
export const CLOUD_STATES = ["off", "on", "sent", "returned"] as const;
export const VISUAL_TYPES: readonly FrameType[] = ["image", "screenshot", "page", "video"];

// PRD 5.5 order. tags_removed and strips_removed are additive keys (DECISIONS.md, 2026-10-01).
export const FRAME_KEY_ORDER = [
  "lightwell",
  "uid",
  "title",
  "title_by",
  "type",
  "state",
  "captured_at",
  "captured_via",
  "source",
  "note",
  "for",
  "assets",
  "palette",
  "palette_names",
  "palette_by",
  "light",
  "mood",
  "mood_by",
  "tags",
  "tags_owner",
  "tags_removed",
  "tags_why",
  "strips",
  "strips_removed",
  "summary",
  "cloud",
  "cloud_by",
  "enrich",
  "feedback",
  "seen",
  "sweep",
] as const;

// PRD 5.6.
export const STRIP_KEY_ORDER = [
  "lightwell",
  "slug",
  "title",
  "pinned",
  "order",
  "by",
  "fixer",
  "rule",
  "cloud",
  "created_at",
] as const;

// PRD 5.7.
export const SHEET_KEY_ORDER = [
  "lightwell",
  "sheet",
  "harness",
  "event",
  "session",
  "cwd",
  "task_head",
  "created_at",
  "frames",
  "scores",
  "chars",
] as const;

// Free text always gets double quotes, so a title like "yes" or "2026" never changes type.
export const ALWAYS_QUOTED_KEYS: ReadonlySet<string> = new Set([
  "title",
  "note",
  "for",
  "summary",
  "context",
  "app",
  "url",
  "task_head",
  "fixer",
  "cwd",
  "session",
  "event",
]);

// Bun.YAML reads on/off as booleans, so `cloud` is written plain (as in the PRD) and read back tolerantly.
export const PLAIN_ENUM_KEYS: ReadonlySet<string> = new Set(["cloud"]);

export type FM = Record<string, any>;

export interface Issue {
  path: string;
  message: string;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function isIsoDate(v: unknown): v is string {
  return typeof v === "string" && ISO_RE.test(v) && !Number.isNaN(Date.parse(v));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

// Tolerant read: external editors may write `cloud: off` and get a YAML boolean back.
export function normalizeFrame(fm: FM): FM {
  if (fm.cloud === false) fm.cloud = "off";
  else if (fm.cloud === true) fm.cloud = "on";
  return fm;
}

export function validateFrame(fm: unknown): Issue[] {
  const issues: Issue[] = [];
  const bad = (path: string, message: string) => issues.push({ path, message });
  if (!isObj(fm)) return [{ path: "", message: "frontmatter is not a map" }];

  if (fm.lightwell === undefined) bad("lightwell", "required");
  else if (fm.lightwell !== SCHEMA_VERSION) bad("lightwell", `expected ${SCHEMA_VERSION}, got ${JSON.stringify(fm.lightwell)}`);

  if (fm.uid === undefined) bad("uid", "required");
  else if (!isStr(fm.uid) || !ULID_RE.test(fm.uid)) bad("uid", "not a ULID");

  if (fm.title === undefined) bad("title", "required");
  else if (!isStr(fm.title) || fm.title.trim() === "") bad("title", "empty");
  else if (fm.title.length > 120) bad("title", "longer than 120 characters");

  if (fm.title_by === undefined) bad("title_by", "required");
  else if (fm.title_by !== "auto" && fm.title_by !== "owner") bad("title_by", "expected auto or owner");

  if (fm.type === undefined) bad("type", "required");
  else if (!(FRAME_TYPES as readonly unknown[]).includes(fm.type)) bad("type", `unknown type ${JSON.stringify(fm.type)}`);

  if (fm.state === undefined) bad("state", "required");
  else if (!(FRAME_STATES as readonly unknown[]).includes(fm.state)) bad("state", `unknown state ${JSON.stringify(fm.state)}`);

  if (fm.captured_at === undefined) bad("captured_at", "required");
  else if (!isIsoDate(fm.captured_at)) bad("captured_at", "not an ISO 8601 date with offset");

  if (fm.captured_via === undefined) bad("captured_via", "required");
  else if (!(CAPTURED_VIA as readonly unknown[]).includes(fm.captured_via)) bad("captured_via", `unknown value ${JSON.stringify(fm.captured_via)}`);

  if (fm.source !== undefined) {
    if (!isObj(fm.source)) bad("source", "not a map");
    else
      for (const k of ["url", "app", "context"])
        if (fm.source[k] != null && !isStr(fm.source[k])) bad(`source.${k}`, "not a string");
  }
  for (const k of ["note", "for"]) if (fm[k] != null && !isStr(fm[k])) bad(k, "not a string");

  if (fm.assets !== undefined) {
    const a = fm.assets;
    if (!isObj(a)) bad("assets", "not a map");
    else {
      for (const k of ["original", "thumb"]) if (a[k] != null && !isStr(a[k])) bad(`assets.${k}`, "not a string");
      if (a.extra !== undefined && (!Array.isArray(a.extra) || !a.extra.every(isStr))) bad("assets.extra", "not a list of strings");
      if (a.full_media !== undefined && typeof a.full_media !== "boolean") bad("assets.full_media", "not a boolean");
    }
  }

  if (fm.palette !== undefined) {
    if (!Array.isArray(fm.palette)) bad("palette", "not a list");
    else {
      if (fm.palette.length > 6) bad("palette", "more than 6 colours");
      fm.palette.forEach((h, i) => {
        if (!isStr(h) || !HEX_RE.test(h)) bad(`palette[${i}]`, "not a #rrggbb hex");
      });
    }
  }
  if (fm.palette_names !== undefined && (!Array.isArray(fm.palette_names) || !fm.palette_names.every(isStr)))
    bad("palette_names", "not a list of strings");

  if (fm.light !== undefined) {
    if (!isObj(fm.light)) bad("light", "not a map");
    else
      for (const k of ["temperature", "brightness", "grain", "saturation"]) {
        const v = fm.light[k];
        if (v === undefined) continue;
        if (typeof v !== "number" || v < 0 || v > 1) bad(`light.${k}`, "not a number between 0 and 1");
      }
  }

  if (fm.mood !== undefined) {
    if (!Array.isArray(fm.mood) || !fm.mood.every(isStr)) bad("mood", "not a list of strings");
    else if (fm.mood_by === "owner") {
      if (fm.mood.length > MAX_OWNER_MOOD) bad("mood", `more than ${MAX_OWNER_MOOD} words`);
    } else if (fm.mood.length < 2 || fm.mood.length > 3) bad("mood", "expected 2 or 3 words");
  }

  for (const k of ["mood_by", "palette_by", "cloud_by"]) if (fm[k] !== undefined && fm[k] !== "owner") bad(k, "expected owner");

  for (const k of ["tags", "tags_owner", "tags_removed", "strips_removed"]) {
    if (fm[k] === undefined) continue;
    if (!Array.isArray(fm[k]) || !fm[k].every(isStr)) bad(k, "not a list of strings");
  }
  if (Array.isArray(fm.tags) && fm.tags.length > 7) bad("tags", "more than 7 tags");
  if (Array.isArray(fm.tags_owner) && fm.tags_owner.length > 7) bad("tags_owner", "more than 7 tags");
  if (fm.tags_why !== undefined) {
    if (!isObj(fm.tags_why)) bad("tags_why", "not a map");
    else
      for (const [k, v] of Object.entries(fm.tags_why))
        if (!isStr(v) || v.length > 60) bad(`tags_why.${k}`, "not a string of at most 60 characters");
  }

  if (fm.strips !== undefined) {
    if (!Array.isArray(fm.strips) || !fm.strips.every(isStr)) bad("strips", "not a list of strings");
    else
      fm.strips.forEach((s, i) => {
        if (!SLUG_RE.test(s)) bad(`strips[${i}]`, "not a slug");
      });
  }

  if (fm.summary !== undefined && (!isStr(fm.summary) || fm.summary.length > 160)) bad("summary", "not a string of at most 160 characters");

  if (fm.cloud === undefined) bad("cloud", "required");
  else if (!(CLOUD_STATES as readonly unknown[]).includes(fm.cloud)) bad("cloud", "expected off, on, sent or returned");

  if (fm.enrich === undefined) bad("enrich", "required");
  else if (!isObj(fm.enrich)) bad("enrich", "not a map");
  else {
    if (!isInt(fm.enrich.version)) bad("enrich.version", "not an integer");
    if (typeof fm.enrich.done !== "boolean") bad("enrich.done", "not a boolean");
    if (!isObj(fm.enrich.stages)) bad("enrich.stages", "not a map");
    else
      for (const [k, v] of Object.entries(fm.enrich.stages))
        if (!isStr(v) || !(v === "ok" || v.startsWith("skip:") || v.startsWith("error:"))) bad(`enrich.stages.${k}`, "expected ok, skip:<reason> or error:<reason>");
  }

  if (fm.feedback !== undefined) {
    if (!isObj(fm.feedback)) bad("feedback", "not a map");
    else {
      for (const k of ["used", "not_this"]) {
        const v = fm.feedback[k];
        if (v !== undefined && (!isInt(v) || v < 0)) bad(`feedback.${k}`, "not a non-negative integer");
      }
      if (fm.feedback.last != null && !isStr(fm.feedback.last)) bad("feedback.last", "not a string");
    }
  }
  if (fm.seen !== undefined) {
    if (!isObj(fm.seen)) bad("seen", "not a map");
    else {
      if (fm.seen.opened !== undefined && (!isInt(fm.seen.opened) || fm.seen.opened < 0)) bad("seen.opened", "not a non-negative integer");
      if (fm.seen.last_opened != null && !isStr(fm.seen.last_opened)) bad("seen.last_opened", "not a string");
    }
  }
  if (fm.sweep !== undefined && !isObj(fm.sweep)) bad("sweep", "not a map");

  return issues;
}

export function validateStrip(fm: unknown): Issue[] {
  const issues: Issue[] = [];
  const bad = (path: string, message: string) => issues.push({ path, message });
  if (!isObj(fm)) return [{ path: "", message: "frontmatter is not a map" }];
  if (fm.lightwell !== SCHEMA_VERSION) bad("lightwell", `expected ${SCHEMA_VERSION}`);
  if (!isStr(fm.slug) || !SLUG_RE.test(fm.slug)) bad("slug", "not a slug");
  if (!isStr(fm.title) || fm.title.trim() === "") bad("title", "empty");
  if (typeof fm.pinned !== "boolean") bad("pinned", "not a boolean");
  if (!isInt(fm.order)) bad("order", "not an integer");
  if (fm.by !== "auto" && fm.by !== "owner") bad("by", "expected auto or owner");
  if (fm.fixer != null && !isStr(fm.fixer)) bad("fixer", "not a string");
  return issues;
}

export function formatIssues(issues: readonly Issue[]): string {
  return issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join("; ");
}
