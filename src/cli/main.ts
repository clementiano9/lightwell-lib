delete process.env.LIGHTWELL_SHIM_DEPTH;
import { VERSION } from "../version.ts";
import { GLOBAL_FLAGS, UsageError, parseArgs, splitCommand } from "./args.ts";
import { CliError, EXIT, type CommandModule, type Ctx } from "./ctx.ts";

// Every command is loaded on demand so `taste version` and hooks stay cheap.
const COMMANDS: Record<string, () => Promise<CommandModule>> = {
  add: () => import("./commands/add.ts"),
  list: () => import("./commands/list.ts"),
  get: () => import("./commands/get.ts"),
  search: () => import("./commands/search.ts"),
  reindex: () => import("./commands/reindex.ts"),
  note: () => import("./commands/note.ts"),
  tag: () => import("./commands/tag.ts"),
  strip: () => import("./commands/strip.ts"),
  pin: () => import("./commands/pin.ts"),
  feedback: () => import("./commands/feedback.ts"),
  export: () => import("./commands/export.ts"),
  import: () => import("./commands/import.ts"),
  doctor: () => import("./commands/doctor.ts"),
  daemon: () => import("./commands/daemon.ts"),
  open: () => import("./commands/open.ts"),
  digest: () => import("./commands/digest.ts"),
  enrich: () => import("./commands/enrich.ts"),
  stats: () => import("./commands/stats.ts"),
  why: () => import("./commands/why.ts"),
  install: () => import("./commands/install.ts"),
  uninstall: () => import("./commands/migrate.ts"),
  migrate: () => import("./commands/migrate.ts"),
  mcp: () => import("./commands/mcp.ts"),
  setup: () => import("./commands/setup.ts"),
};

// Known commands that arrive in later milestones.
const LATER: Record<string, string> = {
};

// Capture clients (M6). `taste install chrome|hotkey|raycast|finder` is handled by its own command module.
const CAPTURE_TARGETS = new Set(["chrome", "hotkey", "raycast", "finder"]);

const USAGE = `usage: taste <command> [flags]

capture   add <url|path|-> [--text t] [--note n] [--for p] [--title t] [--via v]
browse    list, get <uid|id|path>, search "<query>"
edit      note <uid> <text>, tag <uid> +a -b, strip <uid> +s -s, pin <slug>, feedback <uid> used|not-this
library   reindex, export, import <dir> --from folder, doctor
daemon    daemon run|install|uninstall|start|stop|status|rotate-token, open [uid], digest --for "<task>"
agents    why [--sheet id|--last n], install|uninstall claude|codex|gemini|cursor|agents-md|all [--home dir] [--project dir] [--dry-run], mcp, hook <name>
capture   install|uninstall chrome|hotkey|raycast|finder [--home dir] [--dry-run], native-host
setup     setup status [--json] [--home dir]
other     version

global flags: --json  --home <dir>  --quiet  --no-daemon  --help`;

async function flush(stdout: string, stderr: string): Promise<void> {
  try {
    if (stdout) await Bun.write(Bun.stdout, stdout);
    if (stderr) await Bun.write(Bun.stderr, stderr);
  } catch {
    // A closed pipe (`taste list | head -1`) is not an error.
  }
}

export async function run(argv: string[]): Promise<number> {
  const { command, rest } = splitCommand(argv);
  if (command === null) {
    if (rest.includes("--version")) {
      await flush(`lightwell ${VERSION}\n`, "");
      return EXIT.ok;
    }
    const help = rest.includes("--help") || rest.length === 0;
    await flush(help ? USAGE + "\n" : "", help ? "" : "taste: unknown flag\n" + USAGE + "\n");
    return help ? EXIT.ok : EXIT.usage;
  }
  if (command === "version") {
    await flush(`lightwell ${VERSION}\n`, "");
    return EXIT.ok;
  }
  if (command === "help") {
    await flush(USAGE + "\n", "");
    return EXIT.ok;
  }
  if (command === "hook") return (await import("./commands/hook.ts")).runHookCommand(rest);
  if (command === "native-host") return (await import("../native-host/host.ts")).runNativeHostCommand(rest);

  const loader =
    (command === "install" || command === "uninstall") && rest.some((t) => CAPTURE_TARGETS.has(t))
      ? () => import("./commands/install-capture.ts")
      : COMMANDS[command];
  if (!loader) {
    const later = LATER[command];
    const msg = later
      ? `taste: '${command}' is not available in this build (planned for ${later})\n`
      : `taste: unknown command '${command}'\n${USAGE}\n`;
    await flush("", msg);
    return later ? EXIT.error : EXIT.usage;
  }

  let stdout = "";
  let stderr = "";
  let code: number;
  try {
    const mod = await loader();
    const { positionals, flags } = parseArgs(rest, { ...GLOBAL_FLAGS, ...(mod.spec ?? {}) });
    if (flags.help) {
      await flush(USAGE + "\n", "");
      return EXIT.ok;
    }
    const pathsMod = await import("../core/paths.ts");
    // For install, uninstall, doctor and setup `--home` names the home folder whose harness config is edited or checked, not the library.
    if (typeof flags.home === "string" && command !== "install" && command !== "uninstall" && command !== "doctor" && command !== "setup") pathsMod.setHomeOverride(flags.home);
    const json = flags.json === true;
    const ctx: Ctx = {
      cmd: command,
      args: positionals,
      flags,
      json,
      quiet: flags.quiet === true,
      noDaemon: flags["no-daemon"] === true,
      paths: pathsMod.resolvePaths(),
      out: (t) => void (stdout += t.endsWith("\n") ? t : t + "\n"),
      err: (t) => void (stderr += t.endsWith("\n") ? t : t + "\n"),
      str: (n) => (typeof flags[n] === "string" ? (flags[n] as string) : undefined),
      bool: (n) => flags[n] === true,
      print: (v) => void (stdout += JSON.stringify(v) + "\n"),
    };
    code = await mod.default(ctx);
  } catch (e) {
    if (e instanceof UsageError) {
      stderr += `taste ${command}: ${e.message}\n`;
      code = EXIT.usage;
    } else if (e instanceof CliError) {
      stderr += `taste ${command}: ${e.message}\n`;
      code = e.code;
    } else {
      const err = e as Error;
      stderr += `taste ${command}: ${err.message}\n`;
      if (process.env.TASTE_DEBUG) stderr += (err.stack ?? "") + "\n";
      code = EXIT.error;
    }
  }
  await flush(stdout, stderr);
  return code;
}

if (import.meta.main) {
  process.exit(await run(process.argv.slice(2)));
}
