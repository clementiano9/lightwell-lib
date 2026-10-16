import { parseInput, readStdin, runGuarded, GUARD_MS } from "../../hooks/common.ts";
import type { Paths } from "../../core/paths.ts";

type Handler = (paths: Paths, input: NonNullable<ReturnType<typeof parseInput>>, log: (m: string) => void) => Promise<object | null>;

// One entry per harness hook (PRD 5.15).
const HOOKS: Record<string, () => Promise<Handler>> = {
  "claude-prompt": async () => {
    const { promptHook } = await import("../../hooks/claude.ts");
    return (p, i, log) => promptHook(p, i, log);
  },
  "claude-session": async () => {
    const { sessionHook } = await import("../../hooks/claude.ts");
    return (p, i, log) => sessionHook(p, i, log);
  },
  "codex-prompt": async () => (await import("../../hooks/codex.ts")).codexPrompt,
  "codex-session": async () => (await import("../../hooks/codex.ts")).codexSession,
  "gemini-before-agent": async () => (await import("../../hooks/gemini.ts")).geminiBeforeAgent,
  "cursor-session": async () => (await import("../../hooks/cursor.ts")).cursorSession,
};

// `taste hook <name>`: stdin JSON in, stdout JSON out, always exit 0. A hook that cannot help prints nothing.
export async function runHookCommand(args: string[]): Promise<number> {
  try {
    const { resolvePaths } = await import("../../core/paths.ts");
    const paths = resolvePaths();
    const name = args.find((a) => !a.startsWith("--")) ?? "";
    const load = HOOKS[name];
    if (!load) return 0;
    const guard = Number(process.env.TASTE_HOOK_GUARD_MS);
    const out = await runGuarded(
      paths,
      name,
      async (log) => {
        const input = parseInput(await readStdin());
        if (!input) {
          log("stdin was not a JSON object");
          return null;
        }
        return (await load())(paths, input, log);
      },
      Number.isFinite(guard) && guard > 0 ? guard : GUARD_MS,
    );
    if (out) await Bun.write(Bun.stdout, out);
  } catch {
    /* fail open */
  }
  return 0;
}

export default async function hook(ctx: { args: string[] }): Promise<number> {
  return runHookCommand(ctx.args);
}
