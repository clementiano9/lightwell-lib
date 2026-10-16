import type { FlagValues } from "./args.ts";
import type { Paths } from "../core/paths.ts";
import type { FlagSpec } from "./args.ts";

export { CliError, EXIT } from "../core/errors.ts";

export interface Ctx {
  cmd: string;
  args: string[];
  flags: FlagValues;
  json: boolean;
  quiet: boolean;
  noDaemon: boolean;
  paths: Paths;
  out(text: string): void;
  err(text: string): void;
  str(name: string): string | undefined;
  bool(name: string): boolean;
  print(value: unknown): void;
}

export interface CommandModule {
  spec?: FlagSpec;
  default(ctx: Ctx): Promise<number>;
}
