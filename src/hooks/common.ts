import { appendFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { recordDecision } from "../core/decision.ts";
import { emit } from "../core/emit.ts";
import { writeFileAtomic } from "../core/fsutil.ts";
import { framesDir, type Paths } from "../core/paths.ts";
import type { Harness } from "../core/sheets.ts";

// The JSON object a harness hook prints. Claude Code and Codex read the same shape; `systemMessage` is shown to the owner.
export interface HookOutput {
  systemMessage?: string;
  hookSpecificOutput: { hookEventName: string; additionalContext: string };
}

export interface HookInput {
  prompt?: unknown;
  session_id?: unknown;
  cwd?: unknown;
  hook_event_name?: unknown;
  source?: unknown;
}

export const GUARD_MS = 1500;
export const DAEMON_TIMEOUT_MS = 700;
// The sentence-vector stage is a quick yes or no from a warm process; a daemon that cannot answer in this time is treated as "no".
export const SEMANTIC_TIMEOUT_MS = 250;

export const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);

// stdin of a hook is a pipe closed by the harness; a terminal or a stuck writer must not hold the hook open.
export async function readStdin(timeoutMs = 1000): Promise<string> {
  if (process.stdin.isTTY) return "";
  return await Promise.race([Bun.stdin.text(), new Promise<string>((r) => setTimeout(() => r(""), timeoutMs))]);
}

export function parseInput(text: string): HookInput | null {
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as HookInput) : null;
  } catch {
    return null;
  }
}

// Why a hook printed nothing. Best effort: a log that cannot be written is not worth a failed prompt.
export function hookLog(paths: Paths, hook: string, message: string): void {
  try {
    mkdirSync(paths.logs, { recursive: true });
    appendFileSync(join(paths.logs, "hook.log"), `${new Date().toISOString()} ${hook} ${message.replace(/\s+/g, " ").slice(0, 300)}\n`);
  } catch {
    /* ignored */
  }
}

export interface DigestRequest {
  prompt: string;
  harness: Harness;
  event: string;
  session?: string;
  cwd?: string;
  gate?: boolean;
  via?: "semantic";
}

export interface DigestReply {
  gated: boolean;
  via?: string | null;
  text: string;
  sheet_id: string | null;
  chars: number;
}

// The daemon keeps the cache warm, so it answers first; any failure falls back to the same function in this process.
export async function digestWithFallback(paths: Paths, req: DigestRequest, log: (m: string) => void): Promise<DigestReply> {
  try {
    const { daemonRequest, DaemonDown } = await import("../daemon/client.ts");
    try {
      const r = await daemonRequest<DigestReply>(paths, "POST", "/api/digest", { ...req, save: true }, { timeoutMs: DAEMON_TIMEOUT_MS });
      if (r.status === 200 && r.body && typeof r.body.text === "string") return r.body;
      log(`daemon answered ${r.status}, answering from the cache`);
    } catch (e) {
      if (!(e instanceof DaemonDown)) log(`daemon call failed: ${(e as Error).message}`);
    }
  } catch (e) {
    log(`daemon client unavailable: ${(e as Error).message}`);
  }
  const [{ openFresh }, { loadConfig }, { buildDigest }] = await Promise.all([
    import("../cache/fresh.ts"),
    import("../core/config.ts"),
    import("../digest/sheet.ts"),
  ]);
  const { db } = openFresh(paths);
  try {
    const r = await buildDigest(db, paths, loadConfig(paths).config, { ...req, save: true });
    return { gated: r.gated, text: r.text, sheet_id: r.sheet_id, chars: r.chars };
  } finally {
    db.close();
  }
}

export const stampOf = (text: string): string => text.split("\n", 1)[0] ?? "";

const libraryHasFrames = (paths: Paths): boolean => {
  try {
    return readdirSync(framesDir(paths)).some((n) => n.endsWith(".md") && !n.startsWith("."));
  } catch {
    return false;
  }
};

export interface NothingHandedOver {
  harness: Harness;
  event: string;
  prompt: string;
  reason: string;
  term?: string;
}

// The gate fired but nothing is close: the model and the owner hear nothing, and `taste why` can still explain it.
export async function recordNothing(paths: Paths, n: NothingHandedOver): Promise<null> {
  emit(paths, "digest", { gated: true, injected: false, chars: 0, harness: n.harness });
  let head: string | null = null;
  try {
    const { loadConfig } = await import("../core/config.ts");
    if (loadConfig(paths).config.digest.store_task_head) head = (await import("../digest/sheet.ts")).taskHeadOf(n.prompt);
  } catch {
    /* the head is optional */
  }
  recordDecision(paths, { harness: n.harness, event: n.event, fired: true, reason: n.reason, term: n.term ?? null, prompt_head: head || null, library_empty: !libraryHasFrames(paths) });
  return null;
}

// A prompt hook hands a session one sheet at most; the last few hundred sessions that had theirs are remembered.
const SESSIONS_KEPT = 500;
const sheetedPath = (paths: Paths): string => join(paths.state, "hook-sessions.json");

function sheetedSessions(paths: Paths): string[] {
  try {
    const v: unknown = JSON.parse(readFileSync(sheetedPath(paths), "utf8"));
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
}

export const hadSheet = (paths: Paths, session: string): boolean => sheetedSessions(paths).includes(session);

export function markSheet(paths: Paths, session: string): void {
  try {
    mkdirSync(paths.state, { recursive: true });
    writeFileAtomic(sheetedPath(paths), JSON.stringify([...sheetedSessions(paths).filter((s) => s !== session), session].slice(-SESSIONS_KEPT)) + "\n");
  } catch {
    /* without the record the session may get a second sheet */
  }
}

// Second stage of the design gate, for a prompt no keyword caught. Only the daemon can answer it (it keeps the embedding process
// warm); with no daemon, or a slow one, the answer is no and the hook stays silent.
export async function semanticFires(paths: Paths, prompt: string, log: (m: string) => void): Promise<boolean> {
  try {
    const { daemonRequest, DaemonDown } = await import("../daemon/client.ts");
    try {
      const r = await daemonRequest<{ fires?: boolean }>(paths, "POST", "/api/gate", { prompt }, { timeoutMs: SEMANTIC_TIMEOUT_MS });
      return r.status === 200 && r.body?.fires === true;
    } catch (e) {
      if (!(e instanceof DaemonDown)) log(`semantic gate: ${(e as Error).message}`);
      return false;
    }
  } catch (e) {
    log(`daemon client unavailable: ${(e as Error).message}`);
    return false;
  }
}

// Runs a hook body under the overall guard. It never throws and never exits non-zero: a failing hook prints nothing.
export async function runGuarded(paths: Paths, hook: string, body: (log: (m: string) => void) => Promise<object | null>, guardMs = GUARD_MS): Promise<string> {
  const log = (m: string) => hookLog(paths, hook, m);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      log(`guard of ${guardMs} ms reached, printing nothing`);
      resolve(null);
    }, guardMs);
  });
  try {
    const out = await Promise.race([body(log), guard]);
    return out ? JSON.stringify(out) + "\n" : "";
  } catch (e) {
    log(`error: ${(e as Error).message}`);
    return "";
  } finally {
    clearTimeout(timer);
  }
}
