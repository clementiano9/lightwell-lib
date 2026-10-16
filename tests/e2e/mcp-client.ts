// Spawns `taste mcp`, speaks the protocol through the official client, and prints one result per line.
//   bun tests/e2e/mcp-client.ts [--no-daemon] [--src]
// Run it inside a sandbox that already holds a library (`. scripts/sandbox.sh && bun scripts/make-demo-library.ts --n 60`).
// By default it starts a daemon first, so the MCP server ranks through HTTP; --no-daemon exercises the cache fallback.
// The server is dist/taste (or $TASTE_BIN); --src runs src/cli/main.ts with bun instead.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { INSTRUCTIONS } from "../../src/mcp/text.ts";

const ROOT = resolve(import.meta.dir, "..", "..");
const withDaemon = !process.argv.includes("--no-daemon");
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
const cmd: string[] = process.argv.includes("--src") ? [process.execPath, join(ROOT, "src", "cli", "main.ts")] : [bin];
const state = process.env.TASTE_STATE!;

const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;

const freePort = () =>
  new Promise<number>((res, rej) => {
    const s = createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => res(p));
    });
  });

let daemon: ReturnType<typeof Bun.spawn> | null = null;
const results: string[] = [];
let failed = false;
const check = (label: string, ok: boolean, detail = "") => {
  results.push(`${label}${detail ? `=${detail}` : ""}`);
  if (!ok) failed = true;
};

async function startDaemon(): Promise<void> {
  env.TASTE_PORT = String(await freePort());
  daemon = Bun.spawn([...cmd, "daemon", "run"], { env: { ...env, TASTE_NO_ENRICH: "1" }, stdout: "ignore", stderr: "ignore" });
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const info = JSON.parse(readFileSync(join(state, "daemon.json"), "utf8"));
      if ((await fetch(`http://127.0.0.1:${info.port}/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await Bun.sleep(50);
  }
  throw new Error("the daemon did not start");
}

async function main(): Promise<void> {
  if (withDaemon) await startDaemon();
  const client = new Client({ name: "lightwell-test", version: "0.0.0" }, { capabilities: {} });
  const transport = new StdioClientTransport({ command: cmd[0]!, args: [...cmd.slice(1), "mcp"], env, stderr: "pipe" });
  const t0 = performance.now();
  await client.connect(transport);
  const initMs = Math.round(performance.now() - t0);
  check("init_ms", initMs < 1000, String(initMs));

  const tools = (await client.listTools()).tools;
  check("tools", tools.map((t) => t.name).sort().join(",") === "get_reference,search_references", tools.map((t) => t.name).sort().join(","));
  const descMax = Math.max(...tools.map((t) => (t.description ?? "").length));
  check("desc_max", descMax < 2048, String(descMax));
  const instructions = client.getInstructions() ?? "";
  check("instructions", instructions === INSTRUCTIONS && instructions.length === 491, String(instructions.length));

  const search = await client.callTool({ name: "search_references", arguments: { query: "warm dusk grainy poster", limit: 6 } });
  const text = (search.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
  const structured = search.structuredContent as { sheet_id: string | null; results: Array<{ uid: string; path: string }> } | undefined;
  const chars = text.length + JSON.stringify(structured ?? {}).length;
  const stamp = /^Lightwell: \d+ references?, run `taste why`\n/.test(text);
  const searchOk = !search.isError && stamp && !!structured && structured.results.length > 0 && !!structured.sheet_id && chars < 20_000;
  results.push(`search_ok=${searchOk} chars=${chars}`);
  if (!searchOk) failed = true;

  const first = structured?.results[0];
  const got = first ? await client.callTool({ name: "get_reference", arguments: { id: first.uid } }) : null;
  const gotText = got ? ((got.content as Array<{ text: string }>)[0]?.text ?? "") : "";
  let gotJson: any = null;
  try {
    gotJson = JSON.parse(gotText);
  } catch {
    /* reported below */
  }
  const getOk = !!got && !got.isError && gotJson?.uid === first?.uid && Array.isArray(gotJson?.images) && gotText.length <= 20_000;
  check("get_ok", getOk, String(getOk));

  const unknown = await client.callTool({ name: "get_reference", arguments: { id: "01ZZZZZZZZZZZZZZZZZZZZZZZZ" } });
  const unknownText = (unknown.content as Array<{ text: string }>)[0]?.text ?? "";
  check("unknown_isError", unknown.isError === true && unknownText === "not found: 01ZZZZZZZZZZZZZZZZZZZZZZZZ", String(unknown.isError === true));

  const bad = await client.callTool({ name: "search_references", arguments: { query: "x", limit: 99 } });
  if (bad.isError !== true) check("bad_args_isError", false, "false");

  await client.close();
}

try {
  await main();
} catch (e) {
  failed = true;
  results.push(`error=${(e as Error).message}`);
} finally {
  (daemon as ReturnType<typeof Bun.spawn> | null)?.kill("SIGTERM");
}
for (const r of results) console.log(r);
console.log(failed ? `MCP FAIL (${withDaemon ? "daemon up" : "no daemon"})` : "MCP PASS");
process.exit(failed ? 1 : 0);
