import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { writeFileAtomic } from "../core/fsutil.ts";
import type { Paths } from "../core/paths.ts";
import { CliError, EXIT } from "../core/errors.ts";
import { isOurShim, isShimText, parseShimTarget, SHIM_HEADER, shimPath } from "./bin.ts";
import { readRecord, recordKey, Session, shq } from "./capture-common.ts";
import type { Report } from "./manifest.ts";

export { isOurShim, parseShimTarget };
export const PATH_LINE = `export PATH="$HOME/.local/bin:$PATH"`;
export const APP_PATH = "/Applications/Lightwell.app";

// The taste binary inside Lightwell.app, which the shim should run once the app is installed.
export const appTasteBin = (app: string = APP_PATH): string => join(app, "Contents", "MacOS", "taste");

function runnable(p: string): boolean {
  try {
    const st = statSync(p);
    return st.isFile() && (st.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

// The installed app's binary, or null. LIGHTWELL_APP names another copy (tests, dev builds); a sandboxed run ignores /Applications.
export function appBinIfPresent(env: Record<string, string | undefined> = process.env): string | null {
  const sandboxed = !!(env.TASTE_HOME?.trim() || env.TASTE_STATE?.trim());
  const app = env.LIGHTWELL_APP || (sandboxed ? null : APP_PATH);
  return app && runnable(appTasteBin(app)) ? appTasteBin(app) : null;
}

const namesTarget = (argv: readonly string[]): boolean => argv.some((a) => a === "--bin" || a === "--target" || a === "--app" || a.startsWith("--bin=") || a.startsWith("--target=") || a.startsWith("--app="));

export interface ShimOpts {
  paths: Paths;
  home: string;
  target: string;
  dryRun: boolean;
}

export function renderShim(target: string): string {
  return `#!/bin/sh
${SHIM_HEADER}
T=${shq(target)}
if [ -n "$LIGHTWELL_SHIM_DEPTH" ]; then
  if [ "$1" = hook ]; then exit 0; fi
  printf 'Lightwell shim loop detected: %s runs the shim again. Run taste install shim --target <the real taste binary>.\\n' "$T" >&2
  exit 127
fi
if [ -f "$T" ] && [ -x "$T" ] && ! [ "$T" -ef "$0" ]; then LIGHTWELL_SHIM_DEPTH=1; export LIGHTWELL_SHIM_DEPTH; exec "$T" "$@"; fi
if [ "$1" = hook ]; then exit 0; fi
printf 'Lightwell is not at %s. Open Lightwell, or run taste install shim.\\n' "$T" >&2
exit 127
`;
}

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

// The shim must run a real executable file that is not a shim itself, or every hook would exec in a loop.
// Returns the target to write. A symlink already at the shim path is about to be replaced, so it is not followed when checking for
// self-reference; a target given as that very link means the binary the link points at.
// With preferApp (the default for `install shim` and `install all`) and no --bin or --target on the command line, an installed
// Lightwell.app wins over the binary the caller found, so the shim does not point back at dist/taste after a migration.
export function assertShimTarget(home: string, target: string, preferApp = true): string {
  if (preferApp && !namesTarget(process.argv)) target = appBinIfPresent() ?? target;
  const shim = shimPath(home);
  const shimIsLink = isLink(shim);
  if ((shimIsLink && resolve(target) === shim) || isLink(target)) target = real(target);
  let st;
  try {
    st = statSync(target);
  } catch {
    throw new CliError(EXIT.notFound, `${target} does not exist`);
  }
  if (!st.isFile() || (st.mode & 0o111) === 0) throw new CliError(EXIT.invalid, `${target} is not an executable file, so the shim cannot run it`);
  let sameFile = false;
  if (!shimIsLink) {
    try {
      const own = lstatSync(shim);
      sameFile = own.ino === st.ino && own.dev === st.dev;
    } catch {
      /* no file at the shim path */
    }
  }
  if (resolve(target) === shim || sameFile || (!shimIsLink && real(target) === real(shim)) || (st.size <= 4096 && isShimText(readText(target)))) {
    throw new CliError(EXIT.conflict, `${target} is the Lightwell shim itself, so the shim would call itself. Run this from the Lightwell app or dist/taste, or pass --target <the real taste binary>.`);
  }
  return target;
}

const readText = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

// A symlink at the shim path is replaced, never written through, because that would overwrite the binary it points at.
// Its target is kept here so uninstall can put the link back.
const linksFile = (paths: Paths): string => join(paths.state, "shim-replaced-links.json");

function readLinks(paths: Paths): Record<string, string> {
  try {
    const v: unknown = JSON.parse(readFileSync(linksFile(paths), "utf8"));
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveLinks(paths: Paths, links: Record<string, string>): void {
  if (Object.keys(links).length === 0) {
    rmSync(linksFile(paths), { force: true });
    return;
  }
  mkdirSync(paths.state, { recursive: true });
  writeFileAtomic(linksFile(paths), JSON.stringify(links, null, 2) + "\n");
}

const isLink = (p: string): boolean => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

export function installShim(o: ShimOpts): Report {
  const target = assertShimTarget(o.home, o.target, false);
  const path = shimPath(o.home);
  const s = new Session("shim", "install", o.paths, o.home, target, o.dryRun);
  if (isLink(path)) {
    const link = readlinkSync(path);
    s.command(`replace the symlink ${path} -> ${link} (put back on uninstall)`);
    if (!o.dryRun) {
      const links = readLinks(o.paths);
      links[recordKey("shim", o.home)] = link;
      saveLinks(o.paths, links);
      rmSync(path, { force: true });
    }
  }
  s.write(path, renderShim(target), 0o755);
  s.commit();
  const dir = join(o.home, ".local", "bin");
  if (!(process.env.PATH ?? "").split(delimiter).some((d) => d === dir)) s.note(`${dir} is not on your PATH. To run taste bare, add this line to your shell profile: ${PATH_LINE}`);
  return s.report();
}

export function uninstallShim(o: Omit<ShimOpts, "target">): Report {
  const path = shimPath(o.home);
  const s = new Session("shim", "uninstall", o.paths, o.home, "", o.dryRun);
  const present = isLink(path) || existsSync(path);
  if (present && !isOurShim(path)) {
    const key = recordKey("shim", o.home);
    const links = readLinks(o.paths);
    if (s.hasRecord || links[key] !== undefined) {
      s.note(`${path} is not a Lightwell shim, so it was left alone, and the shim install record was removed`);
      if (!o.dryRun) {
        delete links[key];
        saveLinks(o.paths, links);
      }
      s.forget();
    } else s.note(`${path} is not a Lightwell shim, so it was left alone`);
    return s.report();
  }
  if (!present && !s.hasRecord) {
    s.changes.push({ file: path, action: "unchanged" });
    return s.report();
  }
  s.restore(path);
  const key = recordKey("shim", o.home);
  const links = readLinks(o.paths);
  const link = links[key];
  if (link !== undefined) {
    s.command(`put back the symlink ${path} -> ${link}`);
    if (!o.dryRun) {
      symlinkSync(link, path);
      delete links[key];
      saveLinks(o.paths, links);
    }
  }
  s.forget();
  return s.report();
}

export const hasShimRecord = (paths: Paths, home: string): boolean => readRecord(paths, recordKey("shim", home)) !== null;

// True when a capture integration (Chrome host, hotkey, Raycast, Finder) was installed with the shim as its binary.
export function shimInUse(paths: Paths, home: string): boolean {
  const shim = shimPath(home);
  return ["chrome", "hotkey", "raycast", "finder"].some((t) => readRecord(paths, recordKey(t, home))?.bin === shim);
}
