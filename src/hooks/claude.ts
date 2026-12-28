import type { Paths } from "../core/paths.ts";
import type { Harness } from "../core/sheets.ts";
import { gate } from "../digest/gate.ts";
import { semanticCandidate } from "../digest/semantic.ts";
import { digestWithFallback, hadSheet, markSheet, recordNothing, semanticFires, stampOf, str, type HookInput, type HookOutput } from "./common.ts";

// The per-prompt hook (opt-in for Claude Code; Codex and Gemini use it too). Silent unless the prompt is a design prompt and
// the library has something close, and it speaks once per session. Then the owner sees the stamp (`systemMessage`) and the
// model gets the whole sheet (`additionalContext`; verified on Claude Code 2.1.284, spike S3). `#taste` always asks again.
export async function promptHook(
  paths: Paths,
  input: HookInput,
  log: (m: string) => void,
  harness: Harness = "claude-code",
  event = "UserPromptSubmit",
): Promise<HookOutput | null> {
  const prompt = str(input.prompt);
  if (!prompt) return null;
  const g = gate(prompt);
  const session = str(input.session_id);
  if (session && g.reason !== "forced" && hadSheet(paths, session)) return null;
  let via: "semantic" | undefined;
  if (!g.fires) {
    if (g.reason !== "none" || !semanticCandidate(prompt) || !(await semanticFires(paths, prompt, log))) return null;
    via = "semantic";
  }
  const reply = await digestWithFallback(paths, { prompt, harness, event, session, cwd: str(input.cwd), gate: true, via }, log);
  if (!reply.text) return recordNothing(paths, { harness, event, prompt, reason: via ?? g.reason, term: g.term });
  if (session) markSheet(paths, session);
  return { systemMessage: stampOf(reply.text), hookSpecificOutput: { hookEventName: event, additionalContext: reply.text } };
}

// SessionStart. A card with the stamp, the patch and the references the owner kept for this project, and nothing for any other
// folder. No `systemMessage`: the owner is not told about every session start.
export async function sessionHook(paths: Paths, input: HookInput, log: (m: string) => void, harness: Harness = "claude-code"): Promise<HookOutput | null> {
  const cwd = str(input.cwd);
  if (!cwd) return null;
  const [{ loadConfig }, { buildSessionCard }] = await Promise.all([import("../core/config.ts"), import("./session.ts")]);
  if (!loadConfig(paths).config.digest.session_card) return null;
  const { openFresh } = await import("../cache/fresh.ts");
  const { db } = openFresh(paths);
  try {
    const card = buildSessionCard(db, paths, { cwd, session: str(input.session_id), harness });
    return card ? { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: card.text } } : null;
  } finally {
    db.close();
  }
}
