import { Database } from "bun:sqlite";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { hasFts5, openDb } from "../cache/db.ts";
import { syncCache } from "../cache/indexer.ts";
import { loadConfig } from "./config.ts";
import { probePhoneInbox, resolvePhoneInboxes } from "./phone.ts";
import { probeSpeech } from "./speech.ts";
import { EXIT } from "./errors.ts";
import { parseFrameText } from "./frame.ts";
import { writeDerived } from "./derived.ts";
import { renderIndex } from "./index-md.ts";
import { retentionDays } from "./letgo.ts";
import { listFrameFiles } from "./library.ts";
import { readEvents } from "../events.ts";
import { configPath, dbPath as cachePath, expandTilde, framesDir, isInside, tokenPath, type Paths } from "./paths.ts";
import { anthropicApiKey } from "./secrets.ts";
import { hasWantedVectors, wantsVectors } from "./vector-need.ts";
import { formatIssues, validateFrame, type Issue } from "./schema.ts";
import { probeTools, type ToolInfo } from "./tools.ts";

export interface InvalidFrame {
  file: string;
  issues: Issue[];
  message: string;
}

export interface DoctorExtras {
  // Filled in by the caller that can see the daemon (CLI or the daemon itself).
  daemon?: object;
}

export interface DoctorResult {
  code: number;
  report: Record<string, unknown>;
  tools: ToolInfo[];
  valid: number;
  invalid: InvalidFrame[];
  warnings: string[];
  errors: string[];
  fixed: string[];
  cache: { exists: boolean; rows: number | null; consistent: boolean | null };
  indexMd: string;
  fts5: boolean;
  libraryExists: boolean;
  pathsOk: boolean;
}

type Env = Record<string, string | undefined>;
export interface Check {
  status: string;
  detail: string;
}

const DAY_MS = 86_400_000;
const sandboxed = (env: Env): boolean => !!(env.TASTE_HOME?.trim() || env.TASTE_STATE?.trim());

// Read-only. A sandboxed run without its own defaults domain leaves the owner's real settings alone (SC4).
async function checkScreenshots(paths: Paths, env: Env): Promise<Check & { location: string | null }> {
  if (sandboxed(env) && !env.TASTE_DEFAULTS_DOMAIN) return { status: "unchecked", location: null, detail: "not read here: TASTE_HOME or TASTE_STATE is set" };
  try {
    const { defaultsDomain, readDefault } = await import("../install/hotkey.ts");
    const raw = readDefault(defaultsDomain(env), "location");
    if (!raw) return { status: "ok", location: null, detail: "the macOS screenshot folder is not changed" };
    const location = resolve(expandTilde(raw));
    if (isInside(location, paths.library)) return { status: "warn", location, detail: `macOS screenshots are saved inside the library (${location}); taste uninstall hotkey puts the old folder back` };
    return { status: "ok", location, detail: location };
  } catch {
    return { status: "unchecked", location: null, detail: "the screenshot folder could not be read" };
  }
}

function checkCapture(paths: Paths, now = Date.now()): Check & { blocked_24h: number; last_blocked: string | null } {
  const blocked = readEvents(paths).filter((e) => e.e === "capture_blocked" && now - Date.parse(e.t) < DAY_MS);
  if (!blocked.length) return { status: "ok", blocked_24h: 0, last_blocked: null, detail: "no blocked captures in the last 24 h" };
  return { status: "blocked", blocked_24h: blocked.length, last_blocked: blocked.at(-1)!.t, detail: `${blocked.length} capture(s) were blocked in the last 24 h; allow Lightwell in Screen Recording (System Settings, Privacy & Security)` };
}

async function checkChrome(paths: Paths, env: Env, home?: string): Promise<Check> {
  if (sandboxed(env) && !home) return { status: "unchecked", detail: "not read here: TASTE_HOME or TASTE_STATE is set" };
  try {
    const { chromeStatus } = await import("../install/chrome.ts");
    const host = chromeStatus(home ?? homedir());
    if (host.status !== "installed") return { status: "not-installed", detail: host.status === "stale" ? `host manifest is stale: ${host.detail}` : "Chrome host not installed; run taste install chrome" };
    const seen = readEvents(paths).some((e) => e.e === "capture" && e.via === "extension");
    return seen ? { status: "ok", detail: "host installed, keeps arrive from Chrome" } : { status: "no-keep-yet", detail: "host installed, no keep yet" };
  } catch {
    return { status: "unchecked", detail: "the Chrome host could not be checked" };
  }
}

export interface SigningInfo {
  name: string;
  path: string;
  signature: "adhoc" | "identity" | "unsigned" | "unknown";
  authority: string | null;
}

function signatureOf(name: string, path: string): SigningInfo {
  let text = "";
  try {
    text = Bun.spawnSync(["/usr/bin/codesign", "-dv", "--verbose=2", path], { stdout: "ignore", stderr: "pipe", timeout: 5000 }).stderr.toString();
  } catch {
    /* no codesign: the signature stays unknown */
  }
  const authority = /^Authority=(.+)$/m.exec(text)?.[1] ?? null;
  const signature = /not signed at all/.test(text) ? "unsigned" : /^Signature=adhoc/m.test(text) ? "adhoc" : authority ? "identity" : "unknown";
  return { name, path, signature, authority };
}

// The compiled binary this process runs from, or the repo's dist/taste when run from source; plus the installed or built Lightwell.app.
async function checkSigning(env: Env): Promise<Check & { items: SigningInfo[] }> {
  const items: SigningInfo[] = [];
  const self = basename(process.execPath) === "taste" ? process.execPath : import.meta.dir.startsWith("/$bunfs") ? null : join(import.meta.dir, "..", "..", "dist", "taste");
  if (self && existsSync(self)) items.push(signatureOf("taste", self));
  try {
    const { APP_EXECUTABLE, findLightwellApp } = await import("./bundle.ts");
    const app = findLightwellApp(env);
    if (app) items.push(signatureOf("app", join(app, APP_EXECUTABLE)));
  } catch {
    /* no app to check */
  }
  const adhoc = items.filter((i) => i.signature === "adhoc");
  if (!adhoc.length) return { status: items.length ? "ok" : "unchecked", items, detail: items.length ? items.map((i) => `${i.name}: ${i.authority ?? i.signature}`).join(", ") : "no built binary found" };
  return { status: "adhoc", items, detail: `${adhoc.map((i) => i.name).join(" and ")} ad-hoc signed, so macOS may ask for permissions again after each rebuild; rebuild with a stable signing identity (scripts/make-signing-identity.sh)` };
}

// A hint only: Lightwell never edits shell files.
function checkLocalBin(env: Env, home?: string): { dir: string | null; shim: boolean; on_path: boolean; hint: string | null } {
  if (sandboxed(env) && !home) return { dir: null, shim: false, on_path: false, hint: null };
  const dir = join(home ?? homedir(), ".local", "bin");
  const shim = existsSync(join(dir, "taste"));
  const on_path = (env.PATH ?? "").split(delimiter).some((d) => d && resolve(d) === dir);
  return { dir, shim, on_path, hint: shim && !on_path ? `export PATH="$HOME/.local/bin:$PATH"` : null };
}

function vectorCounts(db: Database | null, frames: ReadonlyArray<{ fm: Record<string, any> }>): { have: number; want: number } {
  const kinds = new Map<string, Set<string>>();
  if (db) for (const r of db.query("SELECT uid, kind FROM vectors").all() as Array<{ uid: string; kind: string }>) kinds.set(r.uid, (kinds.get(r.uid) ?? new Set<string>()).add(r.kind));
  const wanted = frames.filter((f) => wantsVectors(f.fm));
  return { have: wanted.filter((f) => hasWantedVectors(f.fm, kinds.get(String(f.fm.uid)))).length, want: wanted.length };
}

function safeOpen(file: string): Database | null {
  try {
    return new Database(file, { readonly: true });
  } catch {
    return null;
  }
}

async function appDir(): Promise<string | null> {
  try {
    return (await import("../daemon/server.ts")).resolveAppDir();
  } catch {
    return null;
  }
}

export async function runDoctor(paths: Paths, opts: { fix?: boolean; home?: string } & DoctorExtras = {}): Promise<DoctorResult> {
  const warnings: string[] = [];
  const errors: string[] = [];
  let code: number = EXIT.ok;

  const pathsOk = !isInside(paths.cache, paths.library) && !isInside(paths.state, paths.library);
  if (!pathsOk) {
    errors.push("the cache or state folder is inside the library; sync could corrupt the database");
    code = EXIT.error;
  }

  const cfg = loadConfig(paths);
  if (cfg.error) warnings.push(`config.json is not valid JSON (${cfg.error}); defaults are in use`);

  const wantsClaude = cfg.config.cloud.enabled && cfg.config.cloud.provider === "cli";
  const tools = await probeTools();
  for (const t of tools) {
    if (t.status !== "missing") continue;
    if (t.name === "claude" && !wantsClaude) continue; // only relevant once the owner turns the cloud stage on
    warnings.push(`${t.name} not found: ${t.note}`);
  }
  const fts5 = hasFts5();
  if (!fts5) {
    errors.push("SQLite FTS5 is unavailable, search cannot work");
    code = EXIT.toolMissing;
  }

  const phoneFolders = resolvePhoneInboxes(paths, process.env, cfg.config, opts.home).map(probePhoneInbox);
  const phone = phoneFolders[0]!;
  const phoneBlocked = phoneFolders.find((f) => f.status === "blocked");
  if (phoneBlocked) warnings.push(`phone inbox: ${phoneBlocked.detail}`);
  const speech = await probeSpeech();
  if (speech.status === "model-missing") warnings.push(`speech: ${speech.detail}`);

  const screenshots = await checkScreenshots(paths, process.env);
  if (screenshots.status === "warn") warnings.push(`screenshots: ${screenshots.detail}`);
  const capture = checkCapture(paths);
  if (capture.status === "blocked") warnings.push(`capture: ${capture.detail}`);
  const chrome = await checkChrome(paths, process.env, opts.home);
  const signing = await checkSigning(process.env);
  if (signing.status === "adhoc") warnings.push(`signing: ${signing.detail}`);
  const localBin = checkLocalBin(process.env, opts.home);
  const shim = sandboxed(process.env) && !opts.home ? null : (await import("../install/status.ts")).shimStatus({ home: opts.home });
  if (shim?.status === "stale target") warnings.push(`shim: ${shim.detail}`);

  let tokenInfo: { exists: boolean; mode: string | null; ok: boolean } = { exists: false, mode: null, ok: true };
  if (existsSync(tokenPath(paths))) {
    const mode = (statSync(tokenPath(paths)).mode & 0o777).toString(8);
    tokenInfo = { exists: true, mode, ok: mode === "600" };
    if (!tokenInfo.ok) warnings.push(`token file has mode ${mode}, expected 600`);
  }

  const libraryExists = existsSync(paths.library);
  const valid: Array<{ rel: string; fm: Record<string, any> }> = [];
  const invalid: InvalidFrame[] = [];
  const missingAssets: string[] = [];
  const uidSeen = new Map<string, string>();
  for (const name of listFrameFiles(paths)) {
    const rel = `frames/${name}`;
    let fm;
    try {
      fm = parseFrameText(readFileSync(join(framesDir(paths), name), "utf8")).fm;
    } catch (e) {
      const message = (e as Error).message;
      invalid.push({ file: rel, issues: [{ path: "", message }], message });
      continue;
    }
    const issues = validateFrame(fm);
    if (typeof fm.uid === "string") {
      const other = uidSeen.get(fm.uid);
      if (other) issues.push({ path: "uid", message: `also used by ${other}` });
      else uidSeen.set(fm.uid, rel);
    }
    if (issues.length) {
      invalid.push({ file: rel, issues, message: formatIssues(issues) });
      continue;
    }
    valid.push({ rel, fm });
    const a = fm.assets;
    if (a) for (const p of [a.original, a.thumb, ...(a.extra ?? [])]) if (typeof p === "string" && !existsSync(join(paths.library, p))) missingAssets.push(p);
  }
  if (invalid.length) code = code === EXIT.ok ? EXIT.invalid : code;
  if (missingAssets.length) warnings.push(`${missingAssets.length} asset file(s) named in frames are missing, first: ${missingAssets[0]}`);

  const db = existsSync(cachePath(paths)) ? safeOpen(cachePath(paths)) : null;
  let cache: { exists: boolean; rows: number | null; consistent: boolean | null } = { exists: false, rows: null, consistent: null };
  let indexMd = "unknown";
  let vectors = vectorCounts(null, valid);
  if (db) {
    try {
      vectors = vectorCounts(db, valid);
      const rows = (db.query("SELECT count(*) AS n FROM frames").get() as { n: number }).n;
      cache = { exists: true, rows, consistent: rows === valid.length };
      if (!cache.consistent) warnings.push(`the cache lists ${rows} frames but the library has ${valid.length} valid ones; run taste reindex`);
      const frames = db.query("SELECT captured_at, title, type, mood, palette, strips, path FROM frames ORDER BY captured_at DESC, uid DESC").all() as any[];
      const strips = db.query("SELECT slug, pinned, fixer, path FROM strips ORDER BY pinned DESC, ord ASC, slug ASC").all() as any[];
      const wanted = renderIndex(frames, strips, paths.library).get("INDEX.md");
      const indexFile = join(paths.library, "INDEX.md");
      if (!existsSync(indexFile)) indexMd = valid.length ? "missing" : "ok";
      else indexMd = readFileSync(indexFile, "utf8") === wanted ? "ok" : "stale";
      if (indexMd !== "ok") warnings.push(`INDEX.md is ${indexMd}; run taste reindex`);
    } catch (e) {
      cache = { exists: true, rows: null, consistent: false };
      warnings.push(`the cache could not be read (${(e as Error).message}); run taste reindex --full`);
    } finally {
      db.close();
    }
  } else if (valid.length) {
    warnings.push("no cache yet; it is built by the next search, list or reindex");
  }

  if (vectors.want && vectors.have / vectors.want < 0.9) warnings.push(`${vectors.want - vectors.have} of ${vectors.want} frames lack a search vector; the daemon restores them in the background`);
  const cloudCalls = readEvents(paths).filter((e) => e.e === "net" && e.stage === "cloud");
  const counted = cloudCalls.reduce((n, e) => n + (Number(e.count) || 0), 0);
  // Calls through the claude CLI were not counted before, and every returned frame was sent at least once.
  const sent = { total: Math.max(counted, valid.filter((f) => f.fm.cloud === "returned").length), last_at: cloudCalls.map((e) => e.t).sort().at(-1) ?? null };

  const fixed: string[] = [];
  if (opts.fix && libraryExists && pathsOk) {
    const handle = openDb(paths);
    try {
      syncCache(handle, paths, { touch: true });
      writeDerived(handle, paths);
      fixed.push("rebuilt the cache, INDEX.md and PATCH.md");
    } finally {
      handle.close();
    }
  }

  const report: Record<string, unknown> = {
    ok: code === EXIT.ok,
    paths,
    paths_ok: pathsOk,
    tools: Object.fromEntries(tools.map((t) => [t.name, { status: t.status, path: t.path, version: t.version }])),
    fts5,
    phone_inbox: phone,
    phone_folders: phoneFolders,
    speech,
    screenshots,
    capture,
    chrome,
    signing,
    app_dir: await appDir(),
    local_bin: localBin,
    shim,
    config: { exists: cfg.exists, valid: cfg.error === null, path: configPath(paths), cloud: { ...cfg.config.cloud, has_key: (await anthropicApiKey(process.env)) !== null }, capture: cfg.config.capture, sweep_weekday: cfg.config.sweep_weekday, letgo_days: retentionDays(paths), hotkey: cfg.config.hotkeys.region },
    token: tokenInfo,
    library: { exists: libraryExists, frames: valid.length + invalid.length, valid: valid.length, invalid },
    cache,
    index_md: indexMd,
    sent,
    vectors,
    warnings,
    errors,
    fixed,
  };
  if (opts.daemon) report.daemon = opts.daemon;
  try {
    report.integrations = (await import("../install/status.ts")).integrationStatuses(paths, { home: opts.home });
  } catch {
    report.integrations = [];
  }
  return { code, report, tools, valid: valid.length, invalid, warnings, errors, fixed, cache, indexMd, fts5, libraryExists, pathsOk };
}
