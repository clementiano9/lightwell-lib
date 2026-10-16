import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { print: "bool" };

// Opens the web app signed in: the browser visits /auth?t=<token>, gets its cookie, and lands on the app.
export default async function open(ctx: Ctx): Promise<number> {
  const { daemonStatus } = await import("../../daemon/client.ts");
  const { readToken } = await import("../../daemon/auth.ts");
  const s = await daemonStatus(ctx.paths);
  const token = readToken(ctx.paths);
  if (!s.running || !token) throw new CliError(EXIT.daemonDown, "the daemon is not running; start it with `taste daemon start` (or `taste daemon run` in a terminal)");
  let route = "";
  const ref = ctx.args[0];
  if (ref) {
    const { resolveRef } = await import("../../core/library.ts");
    const { readFrameFile } = await import("../../core/frame.ts");
    route = `#/f/${readFrameFile(await resolveRef(ctx.paths, ref)).fm.uid}`;
  }
  const url = `http://127.0.0.1:${s.port}/auth?t=${token}${route}`;
  if (ctx.bool("print")) ctx.out(url);
  else {
    const p = Bun.spawnSync(["open", url], { stdout: "ignore", stderr: "ignore" });
    if (p.exitCode !== 0) throw new CliError(EXIT.error, "could not launch the default browser; use `taste open --print`");
    if (!ctx.quiet) ctx.out(`opened http://127.0.0.1:${s.port}/${route}`);
  }
  return EXIT.ok;
}
