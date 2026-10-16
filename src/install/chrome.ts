import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { EXTENSION_ID, EXTENSION_KEY, EXTENSION_ORIGIN, HOST_NAME, extensionIdFromKey } from "../native-host/identity.ts";
import wrapperTemplate from "../../integrations/chrome/taste-native-host.sh" with { type: "text" };
import { bundledResource } from "../core/bundle.ts";
import { CliError, EXIT } from "../core/errors.ts";
import { Session, shq, type CaptureOpts } from "./capture-common.ts";
import { resolveTasteBin } from "./bin.ts";
import type { Report } from "./manifest.ts";

export interface ChromeReport extends Report {
  extension_id: string;
  computed_from_key: string;
  host_manifest: string;
  wrapper: string;
  extension_dir: string | null;
}

const SUPPORT: Record<string, string[]> = {
  chrome: ["Google", "Chrome"],
  chromium: ["Chromium"],
  brave: ["BraveSoftware", "Brave-Browser"],
  edge: ["Microsoft Edge"],
  "chrome-for-testing": ["Google", "Chrome for Testing"],
};

export const hostManifestDir = (home: string, browser = "chrome"): string => {
  const parts = SUPPORT[browser];
  if (!parts) throw new CliError(EXIT.usage, `--browser must be one of ${Object.keys(SUPPORT).join(", ")}`);
  return join(home, "Library", "Application Support", ...parts, "NativeMessagingHosts");
};

export const wrapperPath = (home: string, prefix?: string): string => join(prefix ?? join(home, ".local", "bin"), "taste-native-host");

// The extension folder to load unpacked: TASTE_EXTENSION_DIR, next to the compiled binary (dist/taste -> ../extension), or the source tree.
export function findExtensionDir(env: Record<string, string | undefined> = process.env, execPath: string = process.execPath): string | null {
  const candidates = [env.TASTE_EXTENSION_DIR, bundledResource("extension", execPath) ?? undefined, join(dirname(execPath), "..", "extension"), import.meta.dir.startsWith("/$bunfs") ? undefined : join(import.meta.dir, "..", "..", "extension")];
  for (const c of candidates) if (c && existsSync(join(c, "manifest.json"))) return c;
  return null;
}

export function renderWrapper(bin: string): string {
  return wrapperTemplate.replace("__TASTE_BIN__", () => shq(bin));
}

export function hostManifestText(wrapper: string): string {
  return (
    JSON.stringify(
      { name: HOST_NAME, description: "Lightwell: keeps what you send from the browser", path: wrapper, type: "stdio", allowed_origins: [EXTENSION_ORIGIN] },
      null,
      2,
    ) + "\n"
  );
}

function computedFromDisk(dir: string | null): string {
  if (!dir) return EXTENSION_ID;
  try {
    return extensionIdFromKey((JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as { key: string }).key);
  } catch {
    return EXTENSION_ID;
  }
}

function idFromHostManifest(file: string): string {
  try {
    const origin = (JSON.parse(readFileSync(file, "utf8")) as { allowed_origins: string[] }).allowed_origins[0] ?? "";
    return /^chrome-extension:\/\/([a-p]{32})\/$/.exec(origin)?.[1] ?? "";
  } catch {
    return "";
  }
}

export function installChrome(o: CaptureOpts): ChromeReport {
  const bin = resolveTasteBin(o.bin);
  const wrapper = wrapperPath(o.home, o.prefix);
  const manifestFile = join(o.manifestDir ?? hostManifestDir(o.home, o.browser), `${HOST_NAME}.json`);
  const dir = findExtensionDir(o.env);
  const s = new Session("chrome", "install", o.paths, o.home, bin, o.dryRun);
  s.write(wrapper, renderWrapper(bin), 0o755);
  s.write(manifestFile, hostManifestText(wrapper));
  s.commit();
  if (dir) s.note(`Load the extension once: chrome://extensions, turn on Developer mode, Load unpacked, choose ${dir}`);
  else s.note("The extension folder was not found next to this binary. Set TASTE_EXTENSION_DIR to the extension folder and load it unpacked.");
  s.note("The extension id is fixed by the key in its manifest, so the native host accepts it without any further step.");
  return {
    ...s.report(),
    extension_id: o.dryRun ? EXTENSION_ID : idFromHostManifest(manifestFile),
    computed_from_key: computedFromDisk(dir),
    host_manifest: manifestFile,
    wrapper,
    extension_dir: dir,
  };
}

export function uninstallChrome(o: CaptureOpts): ChromeReport {
  const wrapper = wrapperPath(o.home, o.prefix);
  const manifestFile = join(o.manifestDir ?? hostManifestDir(o.home, o.browser), `${HOST_NAME}.json`);
  const s = new Session("chrome", "uninstall", o.paths, o.home, o.bin ?? "", o.dryRun);
  s.restore(manifestFile);
  s.restore(wrapper);
  s.forget();
  s.note("Remove the extension itself in chrome://extensions if you loaded it.");
  return { ...s.report(), extension_id: EXTENSION_ID, computed_from_key: EXTENSION_ID, host_manifest: manifestFile, wrapper, extension_dir: findExtensionDir(o.env) };
}

export interface ChromeStatus {
  status: "installed" | "missing" | "stale";
  detail: string;
}

// For `taste doctor`: is the host manifest there, does it name the right extension, does its path run?
export function chromeStatus(home: string, opts: { browser?: string; manifestDir?: string; prefix?: string } = {}): ChromeStatus {
  const file = join(opts.manifestDir ?? hostManifestDir(home, opts.browser), `${HOST_NAME}.json`);
  if (!existsSync(file)) return { status: "missing", detail: `no ${file}` };
  try {
    const m = JSON.parse(readFileSync(file, "utf8")) as { path: string; allowed_origins: string[] };
    if (m.allowed_origins[0] !== EXTENSION_ORIGIN) return { status: "stale", detail: "the host manifest names a different extension" };
    if (!existsSync(m.path)) return { status: "stale", detail: `${m.path} does not exist` };
    return { status: "installed", detail: file };
  } catch {
    return { status: "stale", detail: "the host manifest is not readable" };
  }
}

export { EXTENSION_KEY };
