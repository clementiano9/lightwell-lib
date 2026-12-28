import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { configPath, type Paths } from "./paths.ts";

export interface Config {
  library: string;
  port: number;
  hotkeys: { region: string | null; clipboard: string | null };
  phone_inbox: string;
  phone: { shortcut_url: string | null };
  digest: { max: number; min_score: number; store_task_head: boolean; session_card: boolean };
  cloud: { enabled: boolean; auto: boolean; model: string | null; provider: "cli" | "api" };
  capture: { trash_original: boolean };
  sweep_weekday: number;
}

export const DEFAULT_CONFIG: Config = {
  library: "~/Taste",
  port: 47821,
  hotkeys: { region: "ctrl+cmd+k", clipboard: null },
  phone_inbox: "~/Library/Mobile Documents/com~apple~CloudDocs/Lightwell Inbox",
  phone: { shortcut_url: null },
  digest: { max: 5, min_score: 0.25, store_task_head: true, session_card: true },
  cloud: { enabled: false, auto: false, model: null, provider: "cli" },
  capture: { trash_original: false },
  sweep_weekday: 0,
};

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// Merges only known keys whose type matches the default; anything else falls back.
function mergeKnown<T>(base: T, over: unknown): T {
  if (!isObj(base) || !isObj(over)) return base;
  const out: Record<string, unknown> = { ...base };
  for (const key of Object.keys(base)) {
    if (!(key in over)) continue;
    const d = (base as Record<string, unknown>)[key];
    const v = over[key];
    if (isObj(d)) out[key] = mergeKnown(d, v);
    else if (d === null) {
      if (v === null || typeof v === "string") out[key] = v;
    } else if (typeof v === typeof d) out[key] = v;
  }
  return out as T;
}

// A sheet carries 3 to 7 frames (PRD 5.13); a hand-edited value outside that range is pulled back in.
function clampDigestMax(c: Config): Config {
  const m = c.digest.max;
  c.digest.max = Number.isInteger(m) ? Math.min(7, Math.max(3, m)) : DEFAULT_CONFIG.digest.max;
  return c;
}

// mergeKnown only checks that the type matches (string for string); a hand-edited value outside the two known providers falls back.
function clampCloudProvider(c: Config): Config {
  if (c.cloud.provider !== "cli" && c.cloud.provider !== "api") c.cloud.provider = DEFAULT_CONFIG.cloud.provider;
  return c;
}

export function parseConfig(text: string): { config: Config; error: string | null } {
  try {
    const parsed: unknown = JSON.parse(text);
    return { config: clampCloudProvider(clampDigestMax(mergeKnown(DEFAULT_CONFIG, parsed))), error: null };
  } catch (e) {
    return { config: structuredClone(DEFAULT_CONFIG), error: (e as Error).message };
  }
}

export function loadConfig(paths: Paths): { config: Config; exists: boolean; error: string | null } {
  let text: string;
  try {
    text = readFileSync(configPath(paths), "utf8");
  } catch {
    return { config: structuredClone(DEFAULT_CONFIG), exists: false, error: null };
  }
  const { config, error } = parseConfig(text);
  return { config, exists: true, error };
}

// Owner edit from Settings only. Merges into the raw file (never written by this process otherwise) so a hand-edited
// field outside the patch, or one this version does not know about, survives.
export function saveConfig(paths: Paths, patch: { cloud?: Partial<Config["cloud"]>; capture?: Partial<Config["capture"]>; sweep_weekday?: number; letgo_days?: number }): Config {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(configPath(paths), "utf8"));
    if (isObj(parsed)) raw = parsed;
  } catch {
    /* no file yet, or unreadable: start fresh rather than lose this write */
  }
  if (patch.cloud) raw.cloud = { ...(isObj(raw.cloud) ? raw.cloud : {}), ...patch.cloud };
  if (patch.capture) raw.capture = { ...(isObj(raw.capture) ? raw.capture : {}), ...patch.capture };
  for (const k of ["sweep_weekday", "letgo_days"] as const) if (patch[k] !== undefined) raw[k] = patch[k];
  mkdirSync(dirname(configPath(paths)), { recursive: true });
  writeFileSync(configPath(paths), `${JSON.stringify(raw, null, 2)}\n`);
  return clampCloudProvider(clampDigestMax(mergeKnown(DEFAULT_CONFIG, raw)));
}
