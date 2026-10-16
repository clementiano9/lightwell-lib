import type { Paths } from "../core/paths.ts";
import { promptHook, sessionHook } from "./claude.ts";
import type { HookInput, HookOutput } from "./common.ts";

// Codex runs the same two events with the same stdin fields and reads the same stdout JSON as Claude Code
// (hooks reference: https://developers.openai.com/codex/hooks), so only the harness name differs.
export const codexPrompt = (paths: Paths, input: HookInput, log: (m: string) => void): Promise<HookOutput | null> => promptHook(paths, input, log, "codex");
export const codexSession = (paths: Paths, input: HookInput, log: (m: string) => void): Promise<HookOutput | null> => sessionHook(paths, input, log, "codex");
