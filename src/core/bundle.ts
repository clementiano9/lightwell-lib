import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// The Contents folder when the running binary is <name>.app/Contents/MacOS/taste, otherwise null.
export function bundleContents(execPath: string = process.execPath): string | null {
  const macos = dirname(execPath);
  if (basename(execPath) !== "taste" || basename(macos) !== "MacOS") return null;
  const contents = dirname(macos);
  return basename(contents) === "Contents" ? contents : null;
}

export function isBundled(execPath: string = process.execPath): boolean {
  return bundleContents(execPath) !== null;
}

// Contents/Resources of the bundle, which holds app/ and extension/.
export function resourcesDir(execPath: string = process.execPath): string | null {
  const contents = bundleContents(execPath);
  return contents ? join(contents, "Resources") : null;
}

export function bundledResource(name: "app" | "extension", execPath: string = process.execPath): string | null {
  const res = resourcesDir(execPath);
  return res ? join(res, name) : null;
}

// Contents/MacOS/lightwell-vision, next to the binary.
export function bundledVision(execPath: string = process.execPath): string | null {
  return isBundled(execPath) ? join(dirname(execPath), "lightwell-vision") : null;
}

export const APP_EXECUTABLE = "Contents/MacOS/Lightwell";

// The Lightwell.app to inspect: LIGHTWELL_APP, the bundle this binary runs from, the one next to it (dist/), the checkout's dist/, then /Applications.
export function findLightwellApp(env: Record<string, string | undefined> = process.env, execPath: string = process.execPath): string | null {
  const contents = bundleContents(execPath);
  const candidates = [
    env.LIGHTWELL_APP,
    contents ? dirname(contents) : undefined,
    join(dirname(execPath), "Lightwell.app"),
    import.meta.dir.startsWith("/$bunfs") ? undefined : join(import.meta.dir, "..", "..", "dist", "Lightwell.app"),
    "/Applications/Lightwell.app",
  ];
  for (const c of candidates) if (c && existsSync(join(c, APP_EXECUTABLE))) return c;
  return null;
}
