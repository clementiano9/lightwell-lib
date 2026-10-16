import { homedir } from "node:os";
import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";
import type { CaptureOpts } from "../../install/capture-common.ts";

// install and uninstall for the capture clients: chrome, hotkey, raycast, finder. main.ts routes here when one of those names is given.
export const spec: FlagSpec = {
  "dry-run": "bool",
  bin: "string",
  prefix: "string",
  "manifest-dir": "string",
  browser: "string",
  "bake-env": "bool",
  "screenshot-inbox": "bool",
  "no-load": "bool",
  label: "string",
  "plist-dir": "string",
  project: "string",
  "mcp-mode": "string",
};

const TARGETS = ["chrome", "hotkey", "raycast", "finder"] as const;
type Target = (typeof TARGETS)[number];

// Written out so the compiled binary bundles every installer.
const RUNNERS: Record<Target, (uninstall: boolean) => Promise<(o: CaptureOpts) => unknown>> = {
  chrome: async (u) => ((m) => (u ? m.uninstallChrome : m.installChrome))(await import("../../install/chrome.ts")),
  hotkey: async (u) => ((m) => (u ? m.uninstallHotkey : m.installHotkey))(await import("../../install/hotkey.ts")),
  raycast: async (u) => ((m) => (u ? m.uninstallRaycast : m.installRaycast))(await import("../../install/raycast.ts")),
  finder: async (u) => ((m) => (u ? m.uninstallFinder : m.installFinder))(await import("../../install/finder.ts")),
};

export default async function installCapture(ctx: Ctx): Promise<number> {
  if (ctx.bool("screenshot-inbox")) throw new CliError(EXIT.usage, "--screenshot-inbox was removed. Lightwell no longer changes macOS settings.");
  const targets = ctx.args.filter((a): a is Target => (TARGETS as readonly string[]).includes(a));
  const unknown = ctx.args.filter((a) => !targets.includes(a as Target));
  if (unknown.length) throw new CliError(EXIT.usage, `${ctx.cmd} cannot mix ${unknown.join(", ")} with the capture targets ${TARGETS.join(", ")}`);
  const uninstall = ctx.cmd === "uninstall";
  const home = ctx.str("home") ?? homedir();
  const { resolveIntegrationBin } = await import("../../install/bin.ts");
  const opts = {
    paths: ctx.paths,
    home,
    bin: uninstall ? ctx.str("bin") : resolveIntegrationBin(home, ctx.str("bin")),
    prefix: ctx.str("prefix"),
    dryRun: ctx.bool("dry-run"),
    env: process.env,
    manifestDir: ctx.str("manifest-dir"),
    browser: ctx.str("browser"),
    bakeEnv: ctx.bool("bake-env"),
    noLoad: ctx.bool("no-load"),
    label: ctx.str("label"),
    plistDir: ctx.str("plist-dir"),
  };

  const reports: Array<Record<string, unknown>> = [];
  for (const t of targets) {
    const run = await RUNNERS[t](uninstall);
    reports.push(run(opts) as unknown as Record<string, unknown>);
  }

  if (ctx.json) {
    if (reports.length === 1) ctx.print(reports[0]);
    else ctx.print({ items: reports });
    return EXIT.ok;
  }
  if (ctx.quiet) return EXIT.ok;
  for (const r of reports) {
    ctx.out(`${r.target} ${r.dry_run ? "would " : ""}${uninstall ? "uninstall" : "install"}`);
    for (const c of r.changes as Array<{ file: string; action: string; detail?: string }>) ctx.out(c.file ? `  ${c.action} ${c.file}${c.detail ? ` (${c.detail})` : ""}` : `  ${c.action} ${c.detail ?? ""}`.trimEnd());
    for (const n of r.notes as string[]) ctx.out(`  note: ${n}`);
  }
  return EXIT.ok;
}
