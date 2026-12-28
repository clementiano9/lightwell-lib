import { homedir } from "node:os";
import { resolve } from "node:path";
import type { FlagSpec } from "../args.ts";
import { expandTilde } from "../../core/paths.ts";
import type { Report } from "../../install/manifest.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { "dry-run": "bool", project: "string", "mcp-mode": "string", "bake-env": "bool", "every-prompt": "bool", bin: "string", target: "string" };

const HARNESSES = ["claude", "codex", "gemini", "cursor"] as const;
type Harness = (typeof HARNESSES)[number];
const TARGETS: readonly string[] = [...HARNESSES, "agents-md", "shim", "all"];

function print(ctx: Ctx, r: Report): void {
  if (r.dry_run) {
    ctx.out(`dry run: nothing was written (${r.action} ${r.target} into ${r.home})`);
    if (r.diff) ctx.out(r.diff.replace(/\n$/, ""));
    for (const c of r.changes) if (c.action === "command") ctx.out(`would run: ${c.detail}`);
  } else {
    ctx.out(`${r.action === "install" ? "installed" : "uninstalled"} ${r.target} (${r.home})`);
    for (const c of r.changes) ctx.out(`  ${c.action.padEnd(9)} ${c.file}${c.detail ? `  (${c.detail})` : ""}`);
    if (r.backup_dir) ctx.out(`backup: ${r.backup_dir}`);
  }
  for (const n of r.notes) ctx.err(`note: ${n}`);
}

export interface DiffFile {
  path: string;
  diff: string;
}

// The report carries one joined diff; the consent sheet wants one entry per file. Each file's block starts at the line before its "+++ <path>" header.
export function diffFiles(r: Report): DiffFile[] {
  const lines = r.diff.split("\n");
  const starts = new Map<string, number>();
  for (const c of r.changes) {
    if (c.action === "unchanged" || c.action === "command" || starts.has(c.file)) continue;
    const at = lines.findIndex((l, i) => i > 0 && l === `+++ ${c.file}` && lines[i - 1]!.startsWith("--- "));
    if (at > 0) starts.set(c.file, at - 1);
  }
  const order = [...starts.entries()].sort((a, b) => a[1] - b[1]);
  const end = (i: number): number => order[i + 1]?.[1] ?? lines.length;
  const out = new Map(order.map(([file, from], i) => [file, { path: file, diff: lines.slice(from, end(i)).join("\n").replace(/\n*$/, "\n") }]));
  // A command (claude mcp add) edits a file without a diff of its own, so it is shown as one pseudo-diff line on the file it changes.
  const sign = r.action === "uninstall" ? "-" : "+";
  const verb = r.action === "uninstall" ? "removed" : "added";
  return r.changes.flatMap((c): DiffFile[] => {
    if (c.action === "command") {
      const detail = c.detail ?? "";
      const line = /\bmcp (add|remove)\b/.test(detail) ? `mcpServers.lightwell (${verb} by running: ${detail})` : detail;
      return [{ path: c.file || r.home, diff: `${sign} ${line}\n` }];
    }
    const f = out.get(c.file);
    return f ? [f] : [];
  });
}

interface Run {
  ctx: Ctx;
  uninstall: boolean;
  home: string;
  explicitHome: boolean;
  bin: string;
  dryRun: boolean;
  mcpMode: "cli" | "direct";
  everyPrompt: boolean;
}

// Each case names its module literally so the compiled binary bundles every installer.
async function runHarness(name: Harness, r: Run): Promise<Report> {
  const base = { paths: r.ctx.paths, bin: r.bin, dryRun: r.dryRun };
  switch (name) {
    case "claude": {
      const m = await import("../../install/claude.ts");
      const opts = { ...base, targets: m.claudeTargets(r.home, process.env, r.explicitHome) };
      return r.uninstall ? m.uninstallClaude(opts) : m.installClaude({ ...opts, mcpMode: r.mcpMode, everyPrompt: r.everyPrompt });
    }
    case "codex": {
      const m = await import("../../install/codex.ts");
      const opts = { ...base, targets: m.codexTargets(r.home, process.env, r.explicitHome) };
      return r.uninstall ? m.uninstallCodex(opts) : m.installCodex(opts);
    }
    case "gemini": {
      const m = await import("../../install/gemini.ts");
      const opts = { ...base, targets: m.geminiTargets(r.home) };
      return r.uninstall ? m.uninstallGemini(opts) : m.installGemini(opts);
    }
    case "cursor": {
      const m = await import("../../install/cursor.ts");
      const opts = { ...base, targets: m.cursorTargets(r.home) };
      return r.uninstall ? m.uninstallCursor(opts) : m.installCursor(opts);
    }
  }
}

async function runProject(project: string, r: Run): Promise<Report> {
  const m = await import("../../install/agents-md.ts");
  const opts = { paths: r.ctx.paths, harnessHome: r.home, project, bin: r.bin, dryRun: r.dryRun };
  return r.uninstall ? m.uninstallAgentsMd(opts) : m.installAgentsMd(opts);
}

export default async function install(ctx: Ctx): Promise<number> {
  const action = ctx.cmd === "uninstall" ? "uninstall" : "install";
  const target = ctx.args[0];
  if (!target) throw new CliError(EXIT.usage, `usage: taste ${action} <claude|codex|gemini|cursor|agents-md|shim|all> [--home <dir>] [--project <dir>] [--dry-run] [--mcp-mode cli|direct] [--every-prompt] [--json]`);
  if (!TARGETS.includes(target)) throw new CliError(EXIT.usage, `unknown target '${target}'`);
  const mcpMode = ctx.str("mcp-mode") ?? "cli";
  if (mcpMode !== "cli" && mcpMode !== "direct") throw new CliError(EXIT.usage, "--mcp-mode must be cli or direct");

  const everyPrompt = ctx.bool("every-prompt");
  if (everyPrompt && (action !== "install" || target !== "claude")) throw new CliError(EXIT.usage, "--every-prompt is only for taste install claude");

  const homeFlag = ctx.str("home");
  const { resolveIntegrationBin, resolveShimTarget, shimPath } = await import("../../install/bin.ts");
  const uninstall = action === "uninstall";
  const home = homeFlag ? resolve(expandTilde(homeFlag)) : homedir();
  const binFlag = ctx.str("bin");
  const shimMod = await import("../../install/shim.ts");
  // `install all` writes the shim first, so every harness entry points at it, even when --dry-run only shows that.
  const installsShim = !uninstall && target === "all";
  const run: Run = {
    ctx,
    uninstall,
    home,
    explicitHome: homeFlag !== undefined,
    bin: target === "shim" ? "" : uninstall ? (binFlag ? resolveShimTarget(binFlag) : safeBin(resolveShimTarget)) : installsShim && !binFlag ? shimPath(home) : resolveIntegrationBin(home, binFlag),
    dryRun: ctx.bool("dry-run"),
    mcpMode,
    everyPrompt,
  };

  const jobs: Array<() => Promise<Report>> = [];
  if (installsShim) {
    const shimTarget = shimMod.assertShimTarget(home, resolveShimTarget(binFlag));
    jobs.push(async () => shimMod.installShim({ paths: ctx.paths, home, target: shimTarget, dryRun: run.dryRun }));
  }
  if (target === "shim") {
    if (uninstall) jobs.push(async () => shimMod.uninstallShim({ paths: ctx.paths, home, dryRun: run.dryRun }));
    else {
      const shimTarget = shimMod.assertShimTarget(home, resolveShimTarget(ctx.str("target") ?? binFlag));
      jobs.push(async () => shimMod.installShim({ paths: ctx.paths, home, target: shimTarget, dryRun: run.dryRun }));
    }
  }
  for (const h of HARNESSES) if (target === "all" || target === h) jobs.push(() => runHarness(h, run));
  if (target === "all" || target === "agents-md") {
    const flag = ctx.str("project");
    const { recordedProjects } = await import("../../install/agents-md.ts");
    const projects = new Set<string>(flag ? [resolve(expandTilde(flag))] : []);
    if (uninstall) for (const p of recordedProjects(ctx.paths, run.home)) projects.add(p);
    if (target === "agents-md" && projects.size === 0) throw new CliError(EXIT.usage, uninstall ? "no project is recorded for this home; pass --project <dir>" : "agents-md needs --project <dir>");
    for (const p of projects) jobs.push(() => runProject(p, run));
  }
  if (uninstall && target === "all" && shimMod.hasShimRecord(ctx.paths, home) && !shimMod.shimInUse(ctx.paths, home)) {
    jobs.push(async () => shimMod.uninstallShim({ paths: ctx.paths, home, dryRun: run.dryRun }));
  }

  const reports: Report[] = [];
  const failures: Array<{ error: string; code: number }> = [];
  if (jobs.length === 1) reports.push(await jobs[0]!());
  else {
    for (const job of jobs) {
      try {
        reports.push(await job());
      } catch (e) {
        if (!(e instanceof CliError)) throw e;
        failures.push({ error: e.message, code: e.code });
        ctx.err(`${action} failed: ${e.message}`);
      }
    }
  }

  const withFiles = (r: Report) => (run.dryRun ? { ...r, files: diffFiles(r) } : r);
  if (ctx.json) {
    ctx.print(
      reports.length === 1 && failures.length === 0 && target !== "all"
        ? withFiles(reports[0]!)
        : { items: reports.map(withFiles), ...(run.dryRun ? { files: reports.flatMap(diffFiles) } : {}), ...(failures.length ? { errors: failures.map((f) => f.error) } : {}) },
    );
  } else for (const r of reports) print(ctx, r);
  if (target === "all" && !run.uninstall && !ctx.str("project")) ctx.err("note: no --project given, so no AGENTS.md block was added to a project");
  if (failures.length) return reports.length ? EXIT.partial : failures[0]!.code;
  return EXIT.ok;
}

// An uninstall works without knowing the binary: it only needs a path to put in the report.
function safeBin(resolveBin: (flag?: string) => string): string {
  try {
    return resolveBin();
  } catch {
    return "";
  }
}
