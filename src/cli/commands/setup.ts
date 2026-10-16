// taste setup status [--json] [--home <dir>]
//
// JSON contract for the native first-run checklist (Lightwell.app, swift/app/Setup). Read-only: nothing is written, no tool is run
// (versions come from package metadata and install paths), and a sandboxed run (TASTE_HOME or TASTE_STATE set) without --home leaves
// the owner's real home alone and reports the home-based rows as "unavailable".
//
//   { "schema": 1, "home": "<home folder inspected>", "rows": Row[] }
//
//   Row = { id, state, label, detail, action?, ...extras }
//     state   "ok"                the item is done
//             "todo"              the owner still has to do it; `action` says how
//             "warn"              set up but needs attention (stale, blocked, too old)
//             "unavailable"       cannot be done or checked here (tool absent, sandbox, depends on an earlier row)
//             "unknown_from_cli"  only the app can tell (macOS permission and login item APIs); the app fills it in
//     label   short name for the row
//     detail  one plain sentence, safe to show as is
//     action  { kind: "cli",  label, args }    the app runs `taste <args>`
//             { kind: "open", label, target }  the app opens or reveals `target` (a path or URL)
//             { kind: "app",  label, target }  the app does it itself (target: "request_screen_recording" | "login_item")
//
//   Rows, in this order, with their extra keys:
//     screen_recording   unknown_from_cli; blocked_24h (captures blocked in the last 24 h)
//     background_item    unknown_from_cli
//     phone_inbox        folders [{path, source, status ok|missing|blocked, waiting, detail}] (both watched folders), shortcut_url,
//                        received (a phone keep exists), shortcut_url_invalid (a saved link was ignored); ok only once received is true, todo "Share one thing from your phone to finish." before
//     chrome_host        ok | todo | warn (stale host manifest)
//     chrome_seen        extension_dir, extensions_url ("chrome://extensions"); unavailable until chrome_host is ok
//     speech             locale
//     shim               path, target, on_path, hint (the shell profile line when ~/.local/bin is not on PATH; the shim still works)
//     claude codex gemini cursor
//                        detected, path, version, installed, verified, hooks_supported (true | false | null when the version is
//                        unknown), integration ("installed" | "installed-unverified" | "partial" | "not found" | "unknown")
//
// `taste setup shortcut-url <url>` saves phone.shortcut_url (only https://www.icloud.com/shortcuts/..., else exit 6) and prints it;
// `taste setup shortcut-url --clear` removes it. With --json both print {"shortcut_url": string | null}.
//
// `taste install <tool> --dry-run --json` returns the install report plus files: [{ path, diff }] for the consent sheet.
// A command effect (`claude mcp add`, which edits ~/.claude.json) is one more entry whose diff is a single pseudo-diff line.

import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import type { FlagSpec } from "../args.ts";
import { writeFileAtomic } from "../../core/fsutil.ts";
import { loadConfig } from "../../core/config.ts";
import { readEvents } from "../../events.ts";
import { configPath, dbPath, expandTilde, type Paths } from "../../core/paths.ts";
import { probePhoneInbox, readShortcutUrl, resolvePhoneInboxes, validShortcutUrl } from "../../core/phone.ts";
import { probeSpeech } from "../../core/speech.ts";
import { chromeStatus, findExtensionDir } from "../../install/chrome.ts";
import { MIN_HOOKS_VERSION, detectTools, type ToolDetection } from "../../install/detect.ts";
import { integrationStatuses, shimStatus, type Integration } from "../../install/status.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { clear: "bool" };

export type RowState = "ok" | "todo" | "warn" | "unavailable" | "unknown_from_cli";

export interface RowAction {
  kind: "cli" | "open" | "app";
  label: string;
  args?: string[];
  target?: string;
}

export interface Row {
  id: string;
  state: RowState;
  label: string;
  detail: string;
  action?: RowAction;
  [extra: string]: unknown;
}

export interface SetupStatus {
  schema: 1;
  home: string;
  rows: Row[];
}

type Env = Record<string, string | undefined>;

const DAY_MS = 86_400_000;

// A phone keep exists: an events.jsonl capture with via phone, or a frame in the cache with captured_via phone. Read-only.
function phoneKeepExists(paths: Paths, events: ReturnType<typeof readEvents>): boolean {
  if (events.some((e) => e.e === "capture" && e.via === "phone")) return true;
  if (!existsSync(dbPath(paths))) return false;
  let db: Database | null = null;
  try {
    db = new Database(dbPath(paths), { readonly: true });
    return db.query("SELECT 1 FROM frames WHERE captured_via = 'phone' LIMIT 1").get() !== null;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}
const NOT_READ_HERE = "Not read here: TASTE_HOME or TASTE_STATE is set. Pass --home to inspect a home folder.";

function toolRow(det: ToolDetection, integ: Integration | undefined, homeKnown: boolean): Row {
  const status = integ?.status ?? null;
  const installed = status === "installed" || status === "installed-unverified";
  const extras = {
    detected: det.detected,
    path: det.path,
    version: det.version,
    installed,
    verified: status === "installed",
    hooks_supported: det.hooks_supported,
    integration: status ?? "unknown",
  };
  const row = (state: RowState, detail: string, action?: RowAction): Row => ({ id: det.id, state, label: det.name, detail, ...(action ? { action } : {}), ...extras });
  if (!homeKnown) return row("unavailable", NOT_READ_HERE);
  const min = MIN_HOOKS_VERSION[det.id];
  const connect: RowAction = { kind: "cli", label: "Connect", args: ["install", det.id] };
  const seen = det.version ? `${det.name} ${det.version}` : det.name;
  if (status === "partial") return row("warn", `Some Lightwell entries are missing (${integ!.detail}). Connect again to repair them.`, { ...connect, label: "Repair" });
  if (!det.detected) return installed ? row("warn", `Lightwell is set up for ${det.name}, but ${det.name} was not found on this Mac.`) : row("unavailable", `${det.name} was not found on this Mac.`);
  if (!installed) return row("todo", det.hooks_supported === false ? `Found ${seen}. Its hooks need ${min} or newer, so update it, then connect.` : `Found ${seen}. Connect it so it can use your references.`, connect);
  if (det.hooks_supported === false) return row("warn", `Connected, but ${seen} is too old for hooks. Update ${det.name} to ${min} or newer, then trust the hooks in /hooks.`);
  if (det.id === "codex" && status !== "installed") return row("ok", "Connected. Start Codex, type /hooks and trust the two Lightwell hooks once.");
  return row("ok", `Connected${det.version ? ` (${seen})` : ""}.`);
}

export async function buildSetupStatus(paths: Paths, opts: { home?: string; env?: Env } = {}): Promise<SetupStatus> {
  const env = opts.env ?? process.env;
  const sandboxed = !!(env.TASTE_HOME?.trim() || env.TASTE_STATE?.trim());
  const home = opts.home ?? homedir();
  const homeKnown = !sandboxed || opts.home !== undefined;
  const rows: Row[] = [];

  const events = readEvents(paths);
  const blocked = events.filter((e) => e.e === "capture_blocked" && Date.now() - Date.parse(e.t) < DAY_MS).length;
  rows.push({
    id: "screen_recording",
    state: "unknown_from_cli",
    label: "Screen Recording",
    detail: blocked ? `Lightwell only saves the region you drag. ${blocked} capture(s) were blocked in the last 24 h.` : "Lightwell only saves the region you drag. The app checks whether access is granted.",
    action: { kind: "app", label: "Request access", target: "request_screen_recording" },
    blocked_24h: blocked,
  });
  rows.push({ id: "background_item", state: "unknown_from_cli", label: "Open at login", detail: "The app checks whether Lightwell opens when you log in.", action: { kind: "app", label: "Open at login", target: "login_item" } });

  const cfg = loadConfig(paths).config;
  const folders = resolvePhoneInboxes(paths, env, cfg, opts.home).map(probePhoneInbox);
  const shortcutUrl = readShortcutUrl(paths);
  const badLink = shortcutUrl === null && !!cfg.phone.shortcut_url?.trim();
  const BAD_LINK = "The saved Shortcut link is not an iCloud Shortcut link.";
  const received = phoneKeepExists(paths, events);
  const watched = folders.filter((f) => f.path !== null);
  const phoneExtras = { folders: folders.map((f) => ({ path: f.path, source: f.source, status: f.status, waiting: f.waiting, detail: f.detail })), shortcut_url: shortcutUrl, shortcut_url_invalid: badLink, received };
  const blockedFolder = folders.find((f) => f.status === "blocked");
  const phone = (state: RowState, detail: string, action?: RowAction): Row => ({ id: "phone_inbox", state, label: "Phone inbox", detail, ...(action ? { action } : {}), ...phoneExtras });
  if (watched.length === 0) rows.push(phone("unavailable", "Not watched here: TASTE_HOME or TASTE_STATE is set, so the iCloud folders are left alone."));
  else if (blockedFolder) rows.push(phone("warn", blockedFolder.detail));
  else if (watched.some((f) => f.status === "ok")) {
    const shortcut: RowAction | undefined = shortcutUrl ? { kind: "open", label: "Get the Shortcut", target: shortcutUrl } : undefined;
    rows.push(received ? phone("ok", `Watching ${watched.map((f) => `${f.path} (${f.status})`).join(" and ")}.`) : phone("todo", `${badLink ? `${BAD_LINK} ` : ""}Share one thing from your phone to finish.`, shortcut));
  }
  else rows.push(phone("todo", `${badLink ? `${BAD_LINK} ` : ""}Neither Lightwell Inbox folder exists yet (${watched.map((f) => f.path).join(" and ")}). It appears after the Shortcut saves a first share.`, shortcutUrl ? { kind: "open", label: "Get the Shortcut", target: shortcutUrl } : undefined));

  const extensionDir = findExtensionDir(env);
  const host = homeKnown ? chromeStatus(home) : null;
  if (!host) {
    rows.push({ id: "chrome_host", state: "unavailable", label: "Chrome", detail: NOT_READ_HERE });
  } else if (host.status === "installed") rows.push({ id: "chrome_host", state: "ok", label: "Chrome", detail: "The Chrome host is installed." });
  else
    rows.push({
      id: "chrome_host",
      state: host.status === "stale" ? "warn" : "todo",
      label: "Chrome",
      detail: host.status === "stale" ? `The Chrome host is out of date: ${host.detail}.` : "The Chrome host is not installed.",
      action: { kind: "cli", label: host.status === "stale" ? "Repair" : "Install", args: ["install", "chrome"] },
    });
  const seen = events.some((e) => e.e === "capture" && e.via === "extension");
  const chromeSeen = (state: RowState, detail: string, action?: RowAction): Row => ({ id: "chrome_seen", state, label: "Chrome extension", detail, ...(action ? { action } : {}), extension_dir: extensionDir, extensions_url: "chrome://extensions" });
  if (host?.status !== "installed") rows.push(chromeSeen("unavailable", "Install the Chrome host first."));
  else if (seen) rows.push(chromeSeen("ok", "Keeps arrive from Chrome."));
  else
    rows.push(
      chromeSeen(
        "todo",
        extensionDir ? `Load the extension once: open chrome://extensions, turn on Developer mode, choose Load unpacked, then pick ${extensionDir}.` : "The extension folder was not found. Set TASTE_EXTENSION_DIR to it, then load it unpacked in chrome://extensions.",
        extensionDir ? { kind: "open", label: "Reveal extension folder", target: extensionDir } : undefined,
      ),
    );

  const speech = await probeSpeech(env);
  const speechDetail =
    speech.status === "ok"
      ? `Voice notes are transcribed on this Mac (${speech.locale}).`
      : speech.status === "model-missing"
        ? `The ${speech.locale} speech model is not installed. It is one download, about 20 seconds.`
        : speech.status === "no-helper"
          ? "Voice notes are kept but not transcribed, because the speech helper was not found."
          : "On-device speech is not available on this Mac.";
  const speechRow = (state: RowState, action?: RowAction): Row => ({ id: "speech", state, label: "Voice notes", detail: speechDetail, ...(action ? { action } : {}), locale: speech.locale });
  if (speech.status === "ok") rows.push(speechRow("ok"));
  else if (speech.status === "model-missing") rows.push(speechRow("todo", { kind: "cli", label: "Download now", args: ["doctor", "--install-speech"] }));
  else rows.push(speechRow("unavailable"));

  const shimExtras = (s: ReturnType<typeof shimStatus>) => ({ path: s.path, target: s.target, on_path: s.on_path, hint: s.hint });
  if (!homeKnown) rows.push({ id: "shim", state: "unavailable", label: "taste command", detail: NOT_READ_HERE });
  else {
    const s = shimStatus({ home, env });
    const install: RowAction = { kind: "cli", label: s.status === "stale target" ? "Repair" : "Install", args: ["install", "shim"] };
    const state: RowState = s.status === "ok" ? "ok" : s.status === "missing" ? "todo" : "warn";
    const fixable = s.status === "missing" || s.status === "stale target";
    const detail =
      s.status === "ok"
        ? `The taste command is installed at ${s.path}.${s.on_path ? "" : " Its folder is not on your PATH yet."}`
        : s.status === "missing"
          ? "The taste command is not installed yet."
          : s.status === "stale target"
            ? "The taste command points at a Lightwell that is not there. Open Lightwell, or repair the command."
            : "Another file is in the place of the taste command, so Lightwell left it alone.";
    rows.push({ id: "shim", state, label: "taste command", detail, ...(fixable ? { action: install } : {}), ...shimExtras(s) });
  }

  const detections = detectTools({ home, env, sandboxed });
  const integrations = homeKnown ? integrationStatuses(paths, { home: opts.home, env }) : [];
  for (const det of detections) rows.push(toolRow(det, integrations.find((i) => i.harness === det.id), homeKnown));

  return { schema: 1, home, rows };
}

const SHORTCUT_URL_HELP = "A Shortcut link must start with https://www.icloud.com/shortcuts/";

// Sets or clears phone.shortcut_url in config.json and leaves every other key as it is.
function writeShortcutUrl(paths: Paths, value: string | null): void {
  const file = configPath(paths);
  let raw: Record<string, unknown> = {};
  if (existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
      raw = parsed as Record<string, unknown>;
    } catch {
      throw new CliError(EXIT.invalid, `${file} is not valid JSON, so it was not changed. Fix or remove it first.`);
    }
  }
  const phone = typeof raw.phone === "object" && raw.phone !== null && !Array.isArray(raw.phone) ? (raw.phone as Record<string, unknown>) : {};
  raw.phone = { ...phone, shortcut_url: value };
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(raw, null, 2) + "\n");
}

export default async function setup(ctx: Ctx): Promise<number> {
  const sub = ctx.args[0];
  if (sub === "shortcut-url") {
    const url = ctx.args[1];
    if (ctx.bool("clear") === (url !== undefined) || ctx.args.length > 2) throw new CliError(EXIT.usage, "usage: taste setup shortcut-url <url> | taste setup shortcut-url --clear");
    let saved: string | null = null;
    if (url !== undefined) {
      saved = validShortcutUrl(url);
      if (!saved) throw new CliError(EXIT.invalid, SHORTCUT_URL_HELP);
    }
    writeShortcutUrl(ctx.paths, saved);
    if (ctx.json) ctx.print({ shortcut_url: saved });
    else ctx.out(saved ?? "cleared");
    return EXIT.ok;
  }
  if (sub !== "status" || ctx.args.length !== 1) throw new CliError(EXIT.usage, "usage: taste setup status [--json] [--home <dir>] | taste setup shortcut-url <url|--clear>");
  const homeFlag = ctx.str("home");
  const status = await buildSetupStatus(ctx.paths, { home: homeFlag ? resolve(expandTilde(homeFlag)) : undefined });
  if (ctx.json) {
    ctx.print(status);
    return EXIT.ok;
  }
  for (const r of status.rows) ctx.out(`${r.state.padEnd(16)} ${r.label.padEnd(18)} ${r.detail}`);
  return EXIT.ok;
}
