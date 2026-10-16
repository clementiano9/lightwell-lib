import type { Paths } from "../core/paths.ts";
import { promptHook } from "./claude.ts";
import type { HookInput, HookOutput } from "./common.ts";

// BeforeAgent: Gemini CLI appends `hookSpecificOutput.additionalContext` to the prompt for this turn and shows `systemMessage`
// to the owner (hooks reference: https://geminicli.com/docs/hooks/reference). Silent unless the prompt is a design prompt.
export const geminiBeforeAgent = (paths: Paths, input: HookInput, log: (m: string) => void): Promise<HookOutput | null> =>
  promptHook(paths, input, log, "gemini-cli", "BeforeAgent");
