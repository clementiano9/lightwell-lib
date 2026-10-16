import { resolve } from "node:path";
import type { FlagSpec } from "../args.ts";
import { expandTilde } from "../../core/paths.ts";
import { EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { fix: "bool", "install-speech": "bool" };

export default async function doctor(ctx: Ctx): Promise<number> {
  if (ctx.bool("install-speech")) {
    const { installSpeechModel } = await import("../../core/speech.ts");
    const s = await installSpeechModel();
    if (!ctx.json) ctx.out(`speech   ${s.status}  ${s.detail}`);
  }
  const { runDoctor } = await import("../../core/doctor.ts");
  const { daemonStatus } = await import("../../daemon/client.ts");
  const homeFlag = ctx.str("home");
  const r = await runDoctor(ctx.paths, { fix: ctx.bool("fix"), daemon: await daemonStatus(ctx.paths), home: homeFlag ? resolve(expandTilde(homeFlag)) : undefined });
  const { code, tools, invalid, warnings, errors, fixed, cache, indexMd, fts5, libraryExists, valid } = r;

  if (ctx.json) {
    ctx.print(r.report);
    return code;
  }
  const { paths } = ctx;
  const daemon = r.report.daemon as { running: boolean; port?: number; pid?: number } | undefined;
  ctx.out("Lightwell doctor");
  ctx.out(`library  ${paths.library}${libraryExists ? "" : " (not created yet)"}`);
  ctx.out(`state    ${paths.state}`);
  ctx.out(`cache    ${paths.cache}`);
  for (const t of tools) ctx.out(`tool     ${t.status === "ok" ? "ok     " : "missing"} ${t.name}${t.version ? "  " + t.version : ""}`);
  ctx.out(`search   ${fts5 ? "ok" : "FTS5 missing"}`);
  const speech = r.report.speech as { status: string; detail: string };
  ctx.out(`speech   ${speech.status.padEnd(13)} ${speech.detail}`);
  for (const [label, key] of [["shots", "screenshots"], ["capture", "capture"], ["chrome", "chrome"], ["signing", "signing"]] as const) {
    const c = r.report[key] as { status: string; detail: string };
    ctx.out(`${label.padEnd(8)} ${c.status.padEnd(13)} ${c.detail}`);
  }
  const shim = r.report.shim as { status: string; detail: string } | null;
  if (shim) ctx.out(`shim     ${shim.status.padEnd(13)} ${shim.detail}`);
  const localBin = r.report.local_bin as { hint: string | null };
  if (localBin.hint) ctx.out(`hint     taste is not on your PATH. To run it bare, add this line to your shell profile: ${localBin.hint}`);
  for (const phone of r.report.phone_folders as Array<{ status: string; path: string | null; detail: string }>) ctx.out(`phone    ${phone.status.padEnd(13)} ${phone.path ?? "(not watched)"}  ${phone.detail}`);
  ctx.out(`daemon   ${daemon?.running ? `running (pid ${daemon.pid}, port ${daemon.port})` : "not running (taste daemon install starts it at login)"}`);
  for (const i of (r.report.integrations ?? []) as Array<{ harness: string; status: string; detail: string }>) ctx.out(`harness  ${i.status.padEnd(20)} ${i.harness}${i.detail ? `  (${i.detail})` : ""}`);
  ctx.out(`frames   ${valid} valid, ${invalid.length} invalid`);
  for (const f of invalid) ctx.out(`  invalid ${f.file}: ${f.message}`);
  if (cache.exists) ctx.out(`index    cache ${cache.rows ?? "?"} rows, INDEX.md ${indexMd}`);
  for (const w of warnings) ctx.out(`warning  ${w}`);
  for (const e of errors) ctx.out(`error    ${e}`);
  for (const f of fixed) ctx.out(`fixed    ${f}`);
  ctx.out(code !== EXIT.ok ? `problems found (exit ${code})` : warnings.length ? "look at the warning above" : "all good");
  return code;
}
