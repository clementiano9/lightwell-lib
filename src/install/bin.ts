import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";

// The absolute path of the `taste` binary that harness configs should point at: --bin, this binary when it is the compiled
// one, dist/taste of a source checkout, or whatever `taste` is on PATH.
export function resolveTasteBin(flag?: string): string {
  if (flag) {
    const abs = isAbsolute(flag) ? flag : resolve(flag);
    if (!existsSync(abs)) throw new CliError(EXIT.notFound, `--bin ${flag} does not exist`);
    return abs;
  }
  if (import.meta.dir.startsWith("/$bunfs")) return process.execPath;
  const dist = join(import.meta.dir, "..", "..", "dist", "taste");
  if (existsSync(dist)) return resolve(dist);
  const onPath = Bun.which("taste");
  if (onPath && basename(onPath) === "taste") return onPath;
  throw new CliError(EXIT.toolMissing, "cannot find the taste binary; run scripts/build.sh or pass --bin <path>");
}

export const shimPath = (home: string): string => join(home, ".local", "bin", "taste");

// The second line of every shim we write. The compiled binary also contains the words "Lightwell shim", so identity is this whole line
// on a small regular file, never a substring search.
export const SHIM_HEADER = "# Lightwell shim: installed by 'taste install shim', removed by 'taste uninstall shim'.";
const SHIM_MAX_BYTES = 4096;

export function parseShimTarget(text: string): string | null {
  const m = /^T='((?:[^']|'\\'')*)'$/m.exec(text);
  return m ? m[1]!.replace(/'\\''/g, "'") : null;
}

export const isShimText = (text: string): boolean => {
  const lines = text.split("\n");
  return lines[0] === "#!/bin/sh" && lines[1] === SHIM_HEADER && parseShimTarget(text) !== null;
};

// True only for a plain small file (not a symlink) that has our exact header and a readable target.
export function isOurShim(path: string): boolean {
  try {
    const st = lstatSync(path);
    return st.isFile() && st.size <= SHIM_MAX_BYTES && isShimText(readFileSync(path, "utf8"));
  } catch {
    return false;
  }
}

// A binary that runs from an App Translocation path moves away on the next launch, so nothing may point at it.
export function refuseTranslocated(bin: string): string {
  if (bin.includes("/AppTranslocation/")) {
    throw new CliError(EXIT.conflict, `${bin} is in a temporary macOS location (App Translocation). Move Lightwell.app to /Applications, open it once, then run this again.`);
  }
  return bin;
}

// The binary the shim should run: --bin, or the binary this process is.
export const resolveShimTarget = (flag?: string): string => refuseTranslocated(resolveTasteBin(flag));

// What hooks, MCP entries, the native host wrapper and Raycast should call: --bin, else our shim when it is there, else the real binary.
export function resolveIntegrationBin(home: string, flag?: string): string {
  if (flag) return resolveShimTarget(flag);
  const shim = shimPath(home);
  if (isOurShim(shim)) return shim;
  return resolveShimTarget();
}
