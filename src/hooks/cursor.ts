import type { Paths } from "../core/paths.ts";
import { sessionHook } from "./claude.ts";
import { str, type HookInput } from "./common.ts";

export interface CursorOutput {
  additional_context: string;
}

// sessionStart input carries `workspace_roots` rather than `cwd` (https://cursor.com/docs/hooks); `cwd` is accepted as well.
function folderOf(input: HookInput & { workspace_roots?: unknown }): string | undefined {
  const roots = input.workspace_roots;
  return str(input.cwd) ?? (Array.isArray(roots) ? roots.map(str).find((r) => r !== undefined) : undefined);
}

// Cursor has no per-prompt injection hook, so the session card is its only automatic context. Output is `{"additional_context": ...}`.
export async function cursorSession(paths: Paths, input: HookInput, log: (m: string) => void): Promise<CursorOutput | null> {
  const cwd = folderOf(input);
  if (!cwd) return null;
  const out = await sessionHook(paths, { ...input, cwd }, log, "cursor");
  return out ? { additional_context: out.hookSpecificOutput.additionalContext } : null;
}
