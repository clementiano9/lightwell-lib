import { existsSync } from "node:fs";
import { join } from "node:path";
import { Session, type CaptureOpts } from "./capture-common.ts";
import type { Report } from "./manifest.ts";

export const WORKFLOW_NAME = "Keep in Lightwell.workflow";
export const servicesDir = (home: string): string => join(home, "Library", "Services");

export function installFinder(o: CaptureOpts): Report {
  const s = new Session("finder", "install", o.paths, o.home, o.bin ?? "", o.dryRun);
  s.note("The Finder Quick Action is replaced by Lightwell.app. Install Lightwell.app, then right-click a file, Services, Keep in Lightwell. Nothing was written.");
  return s.report();
}

export function uninstallFinder(o: CaptureOpts): Report {
  const root = join(servicesDir(o.home), WORKFLOW_NAME, "Contents");
  const s = new Session("finder", "uninstall", o.paths, o.home, o.bin ?? "", o.dryRun);
  s.restore(join(root, "document.wflow"));
  s.restore(join(root, "Info.plist"));
  s.forget();
  return s.report();
}

export function finderStatus(home: string): { status: "installed" | "missing"; detail: string } {
  const f = join(servicesDir(home), WORKFLOW_NAME, "Contents", "document.wflow");
  return existsSync(f) ? { status: "installed", detail: f } : { status: "missing", detail: `no ${f}` };
}
