import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { label: "string", "plist-dir": "string", supervised: "bool", "parent-pid": "string" };

const PARENT_POLL_MS = 1000;
const STOP_WAIT_MS = 5000;

const SUBCOMMANDS = ["run", "install", "uninstall", "start", "stop", "status", "rotate-token"];

async function run(ctx: Ctx): Promise<number> {
  const { startDaemon } = await import("../../daemon/server.ts");
  const { detectSupervisor, pidAlive } = await import("../../daemon/info.ts");
  const supervised = ctx.bool("supervised");
  const given = ctx.str("parent-pid");
  const parent = given === undefined ? process.ppid : Number(given);
  if (supervised && (!Number.isInteger(parent) || parent <= 1 || !pidAlive(parent))) {
    // The app is already gone (a parent of pid 1 means it died before we looked), so there is nobody to supervise us.
    console.error(`${new Date().toISOString()} lightwell daemon: supervising app (pid ${given ?? process.ppid}) is not running, exiting`);
    return EXIT.ok;
  }
  const handle = await startDaemon({ paths: ctx.paths, supervisor: detectSupervisor({ supervised }) });
  console.error(`${new Date().toISOString()} lightwell daemon listening on 127.0.0.1:${handle.port} (pid ${process.pid}, library ${ctx.paths.library}${supervised ? ", supervised" : ""})`);
  await new Promise<void>((resolve) => {
    const quit = () => void handle.stop().finally(resolve);
    process.once("SIGTERM", quit);
    process.once("SIGINT", quit);
    if (supervised) {
      // Under the app, the daemon never outlives it: a changed or dead parent means the app is gone.
      const watch = setInterval(() => {
        if (pidAlive(parent) && (given !== undefined || process.ppid === parent)) return;
        clearInterval(watch);
        console.error(`${new Date().toISOString()} lightwell daemon: supervising app is gone, stopping`);
        quit();
      }, PARENT_POLL_MS);
    }
  });
  return EXIT.ok;
}

async function waitGone(pid: number, ms: number): Promise<boolean> {
  const { pidAlive } = await import("../../daemon/info.ts");
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (!pidAlive(pid)) return true;
    await Bun.sleep(100);
  }
  return !pidAlive(pid);
}

async function status(ctx: Ctx): Promise<number> {
  const { daemonStatus } = await import("../../daemon/client.ts");
  const { isLoaded, labelFor } = await import("../../daemon/launchd.ts");
  const label = labelFor(ctx.str("label"));
  const { isPaused, pidAlive, readDaemonInfo } = await import("../../daemon/info.ts");
  const s = await daemonStatus(ctx.paths);
  const managed = isLoaded(label);
  const paused = isPaused(ctx.paths);
  const info = readDaemonInfo(ctx.paths);
  const supervisor = info && pidAlive(info.pid) ? (info.supervisor ?? "none") : "none";
  if (ctx.json) ctx.print({ ...s, label, launchd: managed, paused, supervisor });
  else if (s.running) ctx.out(`running  pid ${s.pid}  port ${s.port}  ${supervisor === "app" ? "supervised by the Lightwell app" : managed ? "launchd " + label : "not under launchd"}`);
  else ctx.out(`not running${paused ? "  (paused)" : ""}${managed ? `  (launchd job ${label} is loaded)` : ""}`);
  return s.running ? EXIT.ok : EXIT.daemonDown;
}

export default async function daemon(ctx: Ctx): Promise<number> {
  const sub = ctx.args[0];
  if (!sub || !SUBCOMMANDS.includes(sub)) throw new CliError(EXIT.usage, `usage: taste daemon ${SUBCOMMANDS.join("|")} [--label l] [--plist-dir d]`);
  const launchd = await import("../../daemon/launchd.ts");
  const label = launchd.labelFor(ctx.str("label"));
  const plistDir = ctx.str("plist-dir");

  switch (sub) {
    case "run":
      return run(ctx);
    case "status":
      return status(ctx);
    case "install": {
      const r = launchd.install(ctx.paths, { label, plistDir });
      if (ctx.json) ctx.print(r);
      else ctx.out(`installed ${r.label}  ${r.plist}`);
      return EXIT.ok;
    }
    case "uninstall": {
      const r = launchd.uninstall(ctx.paths, { label, plistDir });
      if (ctx.json) ctx.print(r);
      else ctx.out(r.wasLoaded ? `uninstalled ${r.label}` : `${r.label} was not loaded`);
      return EXIT.ok;
    }
    case "start": {
      const { isPaused, pidAlive, readDaemonInfo, setPaused } = await import("../../daemon/info.ts");
      if (isPaused(ctx.paths)) {
        setPaused(ctx.paths, false);
        ctx.out("resumed; the Lightwell app starts the daemon again");
        return EXIT.ok;
      }
      const running = readDaemonInfo(ctx.paths);
      if (running && running.supervisor === "app" && pidAlive(running.pid)) {
        ctx.out("already running under the Lightwell app");
        return EXIT.ok;
      }
      if (!launchd.isLoaded(label) && !launchd.bootstrapExisting(ctx.paths, label, plistDir)) {
        throw new CliError(EXIT.error, `no launchd job ${label}; open the Lightwell app, run \`taste daemon install\`, or run \`taste daemon run\` in a terminal`);
      }
      launchd.kickstart(label);
      ctx.out(`started ${label}`);
      return EXIT.ok;
    }
    case "stop": {
      const { appLockHolder, pidAlive, readDaemonInfo, setPaused } = await import("../../daemon/info.ts");
      const running = readDaemonInfo(ctx.paths);
      const alive = running && pidAlive(running.pid) ? running : null;
      // The app may be between daemon restarts, so its lock file counts as well as the daemon's own record.
      if ((alive && alive.supervisor === "app") || appLockHolder(ctx.paths) !== null) {
        // The app restarts a daemon that exits, so the flag goes down before the signal.
        setPaused(ctx.paths, true);
        if (alive) process.kill(alive.pid, "SIGTERM");
        const gone = alive ? await waitGone(alive.pid, STOP_WAIT_MS) : true;
        ctx.out(gone ? "stopped; paused until `taste daemon start`" : `paused; pid ${alive!.pid} has not exited yet`);
        return EXIT.ok;
      }
      const was = launchd.bootout(label);
      ctx.out(was ? `stopped ${label}` : `${label} was not loaded`);
      return EXIT.ok;
    }
    case "rotate-token": {
      const { rotateToken } = await import("../../daemon/auth.ts");
      rotateToken(ctx.paths);
      ctx.out("token rotated; browser sessions end. Run `taste open` for a new one.");
      return EXIT.ok;
    }
  }
  return EXIT.usage;
}
