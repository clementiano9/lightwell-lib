import type { Paths } from "../core/paths.ts";
import type { Harness } from "../core/sheets.ts";
import { gate } from "../digest/gate.ts";
import { semanticCandidate } from "../digest/semantic.ts";
import { digestWithFallback, nothingHandedOver, semanticFires, stampOf, str, type HookInput, type HookOutput } from "./common.ts";

// UserPromptSubmit. Silent unless the prompt is a design prompt. When it is and the library has something close, the owner
// sees the stamp (`systemMessage`) and the model gets the whole sheet (`additionalContext`; verified on Claude Code 2.1.284,
// spike S3). When nothing clears the floor the stamp says so, so a silent hook never hides a decision.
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
  let via: "semantic" | undefined;
  if (!g.fires) {
    if (g.reason !== "none" || !semanticCandidate(prompt) || !(await semanticFires(paths, prompt, log))) return null;
    via = "semantic";
  }
  const reply = await digestWithFallback(paths, { prompt, harness, event, session: str(input.session_id), cwd: str(input.cwd), gate: true, via }, log);
  if (!reply.text) return nothingHandedOver(paths, { harness, event, prompt, reason: via ?? g.reason, term: g.term });
  return { systemMessage: stampOf(reply.text), hookSpecificOutput: { hookEventName: event, additionalContext: reply.text } };
}

// SessionStart. A card with the stamp, the patch and the pinned references, only for folders that look like UI work
// or that frames were kept for. A UI folder whose library has frames but nothing pinned gets a one-line pointer to the pull path
// instead. No `systemMessage`: the owner is not told about every session start.
export async function sessionHook(paths: Paths, input: HookInput, log: (m: string) => void, harness: Harness = "claude-code"): Promise<HookOutput | null> {
  const cwd = str(input.cwd);
  if (!cwd) return null;
  const [{ loadConfig }, { looksLikeUiWork, hasProject, hasFrames, buildSessionCard, pullLine }] = await Promise.all([import("../core/config.ts"), import("./session.ts")]);
  if (!loadConfig(paths).config.digest.session_card) return null;
  const ui = looksLikeUiWork(cwd);
  const { openFresh } = await import("../cache/fresh.ts");
  const { db } = openFresh(paths);
  try {
    if (!ui && !hasProject(db, cwd)) return null;
    const card = buildSessionCard(db, paths, { cwd, session: str(input.session_id), harness });
    if (card) return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: card.text } };
    if (!ui || !hasFrames(db)) return null;
    return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: pullLine(paths.library) } };
  } finally {
    db.close();
  }
}
