import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { netDenied } from "../net/fetch.ts";
import type { Paths } from "./paths.ts";
import { findTool } from "./tools.ts";

export interface SpeechStatus {
  status: "ok" | "model-missing" | "unavailable" | "no-helper";
  locale: string;
  detail: string;
}

const LOCALE = (env: Record<string, string | undefined>) => env.LIGHTWELL_SPEECH_LOCALE?.trim() || "en-US";

async function runHelper(path: string, args: string[], timeoutMs: number): Promise<{ code: number; out: string }> {
  const p = Bun.spawn([path, ...args], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  const timer = setTimeout(() => p.kill(), timeoutMs);
  try {
    const out = await new Response(p.stdout).text();
    return { code: await p.exited, out };
  } finally {
    clearTimeout(timer);
  }
}

// Asks the helper whether on-device transcription can run. It reads nothing from the library and never prompts.
export async function probeSpeech(env: Record<string, string | undefined> = process.env): Promise<SpeechStatus> {
  const locale = LOCALE(env);
  const helper = findTool("lightwell-vision", env);
  if (!helper) return { status: "no-helper", locale, detail: "lightwell-vision not found, voice notes are kept but not transcribed" };
  try {
    const r = await runHelper(helper, ["transcribe", "--status", "--locale", locale], 4000);
    const j = JSON.parse(r.out) as { available?: boolean; model_installed?: boolean; supported?: boolean };
    if (r.code !== 0) return { status: "unavailable", locale, detail: "the helper could not report speech status" };
    if (!j.available) return { status: "unavailable", locale, detail: j.supported === false ? `${locale} is not supported on this Mac` : "on-device speech is not available on this Mac" };
    if (!j.model_installed) return { status: "model-missing", locale, detail: `the ${locale} speech model is not installed; run taste doctor --install-speech (one download, about 20 s)` };
    return { status: "ok", locale, detail: `${locale}, on this Mac` };
  } catch {
    return { status: "unavailable", locale, detail: "the helper could not report speech status" };
  }
}

// The one place speech touches the network: Apple's system model download, only when the owner asks for it.
export async function installSpeechModel(env: Record<string, string | undefined> = process.env): Promise<SpeechStatus> {
  const locale = LOCALE(env);
  const helper = findTool("lightwell-vision", env);
  if (!helper) return { status: "no-helper", locale, detail: "lightwell-vision not found" };
  await runHelper(helper, ["transcribe", "--install-model", "--locale", locale], 180_000);
  return probeSpeech(env);
}

const INSTALL_RETRY_MS = 86_400_000;
const installMarker = (paths: Paths): string => join(paths.state, "speech-install.json");

// Starts the model download for a voice note that found it missing, at most once per 24 h. It stays off when the network is
// denied, and in a sandbox (TASTE_HOME or TASTE_STATE set) unless TASTE_TEST_ALLOW_SPEECH_INSTALL=1 is set (SC7); only a stub-helper test sets it.
export function startSpeechInstallOnce(paths: Paths, env: Record<string, string | undefined> = process.env, now = Date.now()): "started" | "recent" | "blocked" {
  if (netDenied(env)) return "blocked";
  if ((env.TASTE_HOME?.trim() || env.TASTE_STATE?.trim()) && env.TASTE_TEST_ALLOW_SPEECH_INSTALL !== "1") return "blocked";
  try {
    const at = Date.parse((JSON.parse(readFileSync(installMarker(paths), "utf8")) as { started_at?: string }).started_at ?? "");
    if (now - at < INSTALL_RETRY_MS) return "recent";
  } catch {
    /* no marker yet */
  }
  try {
    mkdirSync(paths.state, { recursive: true });
    writeFileSync(installMarker(paths), JSON.stringify({ started_at: new Date(now).toISOString(), locale: LOCALE(env) }) + "\n");
  } catch {
    return "blocked";
  }
  void installSpeechModel(env).catch(() => {});
  return "started";
}
