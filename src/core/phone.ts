import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_CONFIG, loadConfig, type Config } from "./config.ts";
import { configPath, defaultCacheDir, defaultStateDir, expandTilde, type Paths } from "./paths.ts";

// What the Shortcut writes next to a shared item. PRD 5.19: {url, text, note, captured_at}.
export const SIDECAR_KEYS = ["url", "text", "note", "captured_at"] as const;
export const SIDECAR_SUFFIX = ".lightwell.json";
export const SIDECAR_LIMITS = { url: 2000, text: 20000, note: 2000 } as const;
// The short format: lw-<stamp>.lightwell.txt holds one http(s) line (a link) or any other text.
export const TEXT_SUFFIX = ".lightwell.txt";
export const SHORTCUTS_INBOX_REL = ["Library", "Mobile Documents", "iCloud~is~workflow~my~workflows", "Documents", "Lightwell Inbox"];

export interface Sidecar {
  url?: string;
  text?: string;
  note?: string;
  captured_at?: string;
}

const clean = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
};

// Lenient on purpose: a phone recipe written by hand may carry extra keys or wrong types, and the share must still land.
export function parseSidecar(text: string): Sidecar | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out: Sidecar = {};
  const url = clean(o.url, SIDECAR_LIMITS.url);
  if (url) out.url = url;
  const body = clean(o.text, SIDECAR_LIMITS.text);
  if (body) out.text = body;
  const note = clean(o.note, SIDECAR_LIMITS.note);
  if (note) out.note = note;
  const at = clean(o.captured_at, 40);
  if (at && !Number.isNaN(Date.parse(at))) out.captured_at = at;
  return out;
}

// A single http(s) line is a link; anything else is text. Empty content has nothing to keep.
export function parseTextShare(text: string): Sidecar | null {
  const t = text.replace(/^\uFEFF/, "").trim();
  if (!t) return null;
  if (t.length <= SIDECAR_LIMITS.url && /^https?:\/\/\S+$/i.test(t)) return { url: t };
  return { text: t.slice(0, SIDECAR_LIMITS.text) };
}

export const companionSuffix = (name: string): string | null => (name.endsWith(SIDECAR_SUFFIX) ? SIDECAR_SUFFIX : name.endsWith(TEXT_SUFFIX) ? TEXT_SUFFIX : null);

export type InboxSource = "env" | "config" | "default" | "isolated";

export interface InboxTarget {
  dir: string | null;
  source: InboxSource;
}

function explicitConfigValue(paths: Paths): string | null {
  try {
    const v = (JSON.parse(readFileSync(configPath(paths), "utf8")) as { phone_inbox?: unknown }).phone_inbox;
    return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
  } catch {
    return null;
  }
}

// The default folder sits in iCloud Drive, which macOS protects. A run whose state or cache folder is not the default one
// (every sandbox, and every daemon a test starts inside its own process) is isolated and never goes near it; only a folder
// named by the owner or by TASTE_PHONE_INBOX is touched there.
// TASTE_PHONE_INBOX and phone_inbox may name several folders, separated by ":".
const folderList = (v: string): string[] =>
  v
    .split(":")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => resolve(expandTilde(x)));

export function resolvePhoneInboxes(paths: Paths, env: Record<string, string | undefined> = process.env, config?: Config, home?: string): InboxTarget[] {
  const fromEnv = folderList(env.TASTE_PHONE_INBOX ?? "");
  if (fromEnv.length) return [...new Set(fromEnv)].map((dir) => ({ dir, source: "env" as const }));
  const explicit = folderList(explicitConfigValue(paths) ?? "");
  if (explicit.length) return [...new Set(explicit)].map((dir) => ({ dir, source: "config" as const }));
  const sandboxed = ["TASTE_HOME", "TASTE_STATE", "TASTE_CACHE"].some((k) => env[k]?.trim()) || paths.state !== defaultStateDir(home) || paths.cache !== defaultCacheDir(home);
  if (sandboxed) return [{ dir: null, source: "isolated" }];
  const dirs = [resolve(expandTilde(config?.phone_inbox ?? DEFAULT_CONFIG.phone_inbox, home)), join(home ?? homedir(), ...SHORTCUTS_INBOX_REL)];
  return [...new Set(dirs)].map((dir) => ({ dir, source: "default" as const }));
}

// The first watched folder; doctor and status report this one.
export const resolvePhoneInbox = (paths: Paths, env: Record<string, string | undefined> = process.env, config?: Config, home?: string): InboxTarget => resolvePhoneInboxes(paths, env, config, home)[0]!;

// Only an https link on www.icloud.com/shortcuts/ is a Shortcut share link; the normalised link is returned, anything else is null.
export function validShortcutUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const ok = u.protocol === "https:" && u.hostname === "www.icloud.com" && !u.username && !u.password && !u.port && u.pathname.startsWith("/shortcuts/") && u.pathname.length > "/shortcuts/".length;
  return ok ? u.href : null;
}

// The share link of the Shortcut, for the checklist QR. config.json: {"phone": {"shortcut_url": "https://www.icloud.com/shortcuts/..."}}.
// A stored value that is not a Shortcut link reads as null.
export function readShortcutUrl(paths: Paths): string | null {
  const v = loadConfig(paths).config.phone.shortcut_url;
  return v ? validShortcutUrl(v) : null;
}

export interface PhoneInboxStatus {
  status: "ok" | "missing" | "blocked";
  path: string | null;
  source: InboxSource;
  detail: string;
  waiting: number | null;
}

const denied = (e: unknown): boolean => ["EPERM", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "");

const BLOCKED_HELP =
  "macOS does not let this process read that folder. Grant Full Disk Access to Lightwell (System Settings, Privacy & Security, Full Disk Access), or set phone_inbox in config.json to a folder outside iCloud Drive that you sync another way.";

// Reads one folder and nothing else; never creates it. A refused read is reported as blocked, not retried with a different path.
export function probePhoneInbox(target: InboxTarget): PhoneInboxStatus {
  const { dir, source } = target;
  if (!dir) {
    return { status: "missing", path: null, source, detail: "not watched here: TASTE_HOME or TASTE_STATE is set, so the iCloud folder is left alone (set TASTE_PHONE_INBOX to watch a folder)", waiting: null };
  }
  try {
    if (!statSync(dir).isDirectory()) return { status: "missing", path: dir, source, detail: "the path exists but is not a folder", waiting: null };
    const waiting = readdirSync(dir).filter((n) => !n.startsWith(".") || n.endsWith(".icloud")).length;
    return { status: "ok", path: dir, source, detail: waiting ? `${waiting} item(s) waiting` : "empty, ready", waiting };
  } catch (e) {
    if (denied(e)) return { status: "blocked", path: dir, source, detail: BLOCKED_HELP, waiting: null };
    return { status: "missing", path: dir, source, detail: "the folder does not exist yet; it appears after the Shortcut saves a first share", waiting: null };
  }
}

export const sidecarNameFor = (mediaName: string): string[] => {
  const dot = mediaName.lastIndexOf(".");
  const stem = dot > 0 ? mediaName.slice(0, dot) : mediaName;
  return stem === mediaName ? [`${mediaName}${SIDECAR_SUFFIX}`] : [`${mediaName}${SIDECAR_SUFFIX}`, `${stem}${SIDECAR_SUFFIX}`];
};

// Every companion a media file may have: JSON sidecars first, then the short .lightwell.txt forms.
export const companionNamesFor = (mediaName: string): string[] => [...sidecarNameFor(mediaName), ...sidecarNameFor(mediaName).map((n) => n.slice(0, -SIDECAR_SUFFIX.length) + TEXT_SUFFIX)];
