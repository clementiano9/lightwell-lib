import { existsSync } from "node:fs";
import { join } from "node:path";
import script from "../../integrations/raycast/keep-in-lightwell.sh" with { type: "text" };
import type { Paths } from "../core/paths.ts";
import { Session, shq, type CaptureOpts } from "./capture-common.ts";
import { resolveTasteBin } from "./bin.ts";
import type { Report } from "./manifest.ts";

export const SCRIPT_NAME = "keep-in-lightwell.sh";
export const raycastDir = (paths: Paths): string => join(paths.state, "raycast");

export function renderScript(bin: string): string {
  return script.replace('TASTE_BAKED=""', () => `TASTE_BAKED=${shq(bin)}`);
}

export function installRaycast(o: CaptureOpts): Report {
  const bin = resolveTasteBin(o.bin);
  const dir = raycastDir(o.paths);
  const s = new Session("raycast", "install", o.paths, o.home, bin, o.dryRun);
  s.write(join(dir, SCRIPT_NAME), renderScript(bin), 0o755);
  s.commit();
  s.note(`Add the folder to Raycast once: Settings, Extensions, Script Commands, Add Script Directory, ${dir}`);
  return s.report();
}

export function uninstallRaycast(o: CaptureOpts): Report {
  const s = new Session("raycast", "uninstall", o.paths, o.home, o.bin ?? "", o.dryRun);
  s.restore(join(raycastDir(o.paths), SCRIPT_NAME));
  s.forget();
  s.note("Remove the script directory from Raycast settings if you added it.");
  return s.report();
}

export function raycastStatus(paths: Paths): { status: "installed" | "missing"; detail: string } {
  const f = join(raycastDir(paths), SCRIPT_NAME);
  return existsSync(f) ? { status: "installed", detail: `${f} (add ${raycastDir(paths)} in Raycast settings once)` } : { status: "missing", detail: `no ${f}` };
}
