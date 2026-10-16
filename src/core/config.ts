import { readFileSync } from "node:fs";
import { configPath, type Paths } from "./paths.ts";

export interface Config {
  library: string;
  port: number;
  hotkeys: { region: string | null; clipboard: string | null };
  phone_inbox: string;
  phone: { shortcut_url: string | null };
  digest: { max: number; min_score: number; store_task_head: boolean; session_card: boolean };
  cloud: { enabled: boolean; model: string | null };
  sweep_weekday: number;
}

export const DEFAULT_CONFIG: Config = {
  library: "~/Taste",
  port: 47821,
  hotkeys: { region: "ctrl+cmd+k", clipboard: null },
  phone_inbox: "~/Library/Mobile Documents/com~apple~CloudDocs/Lightwell Inbox",
  phone: { shortcut_url: null },
  digest: { max: 5, min_score: 0.25, store_task_head: true, session_card: true },
  cloud: { enabled: false, model: null },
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

export function parseConfig(text: string): { config: Config; error: string | null } {
  try {
    const parsed: unknown = JSON.parse(text);
    return { config: clampDigestMax(mergeKnown(DEFAULT_CONFIG, parsed)), error: null };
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
