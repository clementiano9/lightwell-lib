import { homedir } from "node:os";
import { resolve } from "node:path";
import type { FlagSpec } from "../args.ts";
import { expandTilde, resolvePaths, setHomeOverride } from "../../core/paths.ts";
import { DEFAULT_LABEL } from "../../daemon/launchd.ts";
import { AGENT_LABEL, isSandboxed, refuseSandboxedRealHome } from "../../install/hotkey.ts";
import type { Report } from "../../install/manifest.ts";
import { APP_PATH } from "../../install/shim.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";
import install, { spec as installSpec } from "./install.ts";

// `taste migrate legacy`, and `taste uninstall everything`. Every other `taste uninstall` target goes on to install.ts unchanged.
export const spec: FlagSpec = { ...installSpec, apply: "bool", rollback: "bool", "daemon-label": "string", "agent-label": "string", app: "string", "plist-dir": "string", "no-load": "bool" };

const homeOf = (ctx: Ctx): { home: string; explicitHome: boolean } => {
  const flag = ctx.str("home");
  return { home: flag ? resolve(expandTilde(flag)) : homedir(), explicitHome: flag !== undefined };
};

function printReport(ctx: Ctx, r: Report): void {
  if (r.dry_run) {
    ctx.out(`dry run: nothing was written (uninstall ${r.target} from ${r.home})`);
    for (const c of r.changes) if (c.action !== "unchanged") ctx.out(`  would ${c.action} ${c.file}${c.detail ? `  (${c.detail})` : ""}`.trimEnd());
  } else {
    ctx.out(`uninstalled ${r.target} (${r.home})`);
    for (const c of r.changes) ctx.out(`  ${c.action.padEnd(9)} ${c.file}${c.detail ? `  (${c.detail})` : ""}`.trimEnd());
    if (r.backup_dir) ctx.out(`backup: ${r.backup_dir}`);
  }
  for (const n of r.notes) ctx.err(`note: ${n}`);
}

async function uninstallEverythingCommand(ctx: Ctx): Promise<number> {
  const dry = ctx.bool("dry-run");
  const apply = ctx.bool("apply");
  if (dry === apply) throw new CliError(EXIT.usage, "usage: taste uninstall everything --dry-run|--apply [--home <dir>] [--json]");
  const { home, explicitHome } = homeOf(ctx);
  refuseSandboxedRealHome(home, explicitHome, process.env);
  const { uninstallEverything } = await import("../../install/migrate.ts");
  const res = uninstallEverything({ paths: ctx.paths, home, explicitHome, env: process.env, dryRun: dry });
  for (const f of res.failures) ctx.err(`uninstall failed: ${f.error}`);
  if (ctx.json) ctx.print({ items: res.reports, ...(res.failures.length ? { errors: res.failures.map((f) => f.error) } : {}) });
  else for (const r of res.reports) printReport(ctx, r);
  if (res.failures.length) return res.reports.length ? EXIT.partial : res.failures[0]!.code;
  return EXIT.ok;
}

async function migrateCommand(ctx: Ctx): Promise<number> {
  if (ctx.args[0] !== "legacy" || ctx.args.length !== 1) throw new CliError(EXIT.usage, "usage: taste migrate legacy [--dry-run|--apply|--rollback] [--home <dir>] [--app <Lightwell.app>] [--daemon-label <l>] [--agent-label <l>] [--json]");
  const picked = ["dry-run", "apply", "rollback"].filter((f) => ctx.bool(f));
  if (picked.length > 1) throw new CliError(EXIT.usage, `choose one of --dry-run, --apply and --rollback, not ${picked.map((f) => `--${f}`).join(" and ")}`);
  const mode = picked[0] ?? "dry-run";

  // For this command --home names the home folder to migrate, not the library, so main.ts's library override is undone.
  setHomeOverride(null);
  const paths = resolvePaths();
  const { home, explicitHome } = homeOf(ctx);
  refuseSandboxedRealHome(home, explicitHome, process.env);
  const sandboxed = isSandboxed(process.env);
  const common = {
    paths,
    home,
    explicitHome,
    env: process.env,
    daemonLabel: ctx.str("daemon-label") || process.env.TASTE_DAEMON_LABEL || (sandboxed ? `${DEFAULT_LABEL}.test` : DEFAULT_LABEL),
    agentLabel: ctx.str("agent-label") || (sandboxed ? `${AGENT_LABEL}.test` : AGENT_LABEL),
    plistDir: ctx.str("plist-dir"),
    noLoad: ctx.bool("no-load"),
  };
  const m = await import("../../install/migrate.ts");
  const report = mode === "rollback" ? m.rollbackLegacy(common) : m.migrateLegacy({ ...common, app: resolve(expandTilde(ctx.str("app") ?? APP_PATH)), dryRun: mode === "dry-run" });

  if (ctx.json) ctx.print(report);
  else {
    const title = report.action === "rollback" ? `rolled back the migration (${report.home})` : report.dry_run ? `dry run: nothing was written (migrate legacy for ${report.home})` : `migrated the legacy install (${report.home})`;
    ctx.out(title);
    for (const s of report.steps) ctx.out(`  ${s.status.padEnd(7)} ${s.step}: ${s.detail}`);
    if (report.backup_dir && report.action === "migrate" && !report.dry_run) ctx.out(`undo with: taste migrate legacy --rollback`);
    for (const n of report.notes) ctx.err(`note: ${n}`);
    for (const f of report.failures) ctx.err(`failed: ${f}`);
  }
  return report.failures.length ? EXIT.partial : EXIT.ok;
}

export default async function migrate(ctx: Ctx): Promise<number> {
  if (ctx.cmd === "uninstall") return ctx.args[0] === "everything" ? uninstallEverythingCommand(ctx) : install(ctx);
  return migrateCommand(ctx);
}
