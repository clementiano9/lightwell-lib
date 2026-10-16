export type FlagType = "bool" | "string";
export type FlagSpec = Record<string, FlagType>;
export type FlagValues = Record<string, string | boolean>;

export const GLOBAL_FLAGS: FlagSpec = {
  json: "bool",
  home: "string",
  quiet: "bool",
  "no-daemon": "bool",
  help: "bool",
  version: "bool",
};

export class UsageError extends Error {}

export interface Parsed {
  positionals: string[];
  flags: FlagValues;
}

// Single-dash tokens (`-`, `-b`, `-dash.png`) are always positionals; only `--name` is a flag.
export function parseArgs(argv: readonly string[], spec: FlagSpec): Parsed {
  const positionals: string[] = [];
  const flags: FlagValues = {};
  let i = 0;
  for (; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (!tok.startsWith("--")) {
      positionals.push(tok);
      continue;
    }
    const eq = tok.indexOf("=");
    const name = tok.slice(2, eq === -1 ? undefined : eq);
    const type = spec[name];
    if (!type) throw new UsageError(`unknown flag --${name}`);
    if (type === "bool") {
      if (eq !== -1) throw new UsageError(`--${name} takes no value`);
      flags[name] = true;
    } else if (eq !== -1) {
      flags[name] = tok.slice(eq + 1);
    } else {
      const next = argv[i + 1];
      if (next === undefined) throw new UsageError(`--${name} needs a value`);
      flags[name] = next;
      i++;
    }
  }
  return { positionals, flags };
}

// Finds the command word, skipping global flags that appear before it.
export function splitCommand(argv: readonly string[]): { command: string | null; rest: string[] } {
  const pre: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (!tok.startsWith("--")) {
      return { command: tok, rest: [...pre, ...argv.slice(i + 1)] };
    }
    pre.push(tok);
    const name = tok.slice(2);
    if (GLOBAL_FLAGS[name] === "string" && !tok.includes("=") && i + 1 < argv.length) {
      pre.push(argv[++i]!);
    }
  }
  return { command: null, rest: pre };
}
