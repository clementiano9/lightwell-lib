// Does Claude ask for references only when it should? Runs `claude -p` once per prompt in a throwaway project that holds the
// installed CLAUDE.md block, skill and MCP server, against a sandbox library, and counts search_references and `taste digest` calls.
//   . scripts/sandbox.sh && bun scripts/live-trigger.ts [--only ask|skip|ask3,skip1] [--model sonnet]
// CLAUDE_BIN names the claude to run; an old one on PATH has no --setting-sources.
// Only project settings are loaded (--setting-sources project), so nothing of the owner's setup is read. Each prompt is a live run.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const argv = process.argv.slice(2);
const arg = (name: string, def: string) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1]! : def);
const only = arg("only", "").split(",").filter(Boolean);
const model = arg("model", "sonnet");

const sandbox = process.env.LW_SANDBOX;
if (!sandbox || !process.env.TASTE_HOME?.startsWith(sandbox)) {
  console.error("live-trigger: run `. scripts/sandbox.sh` first");
  process.exit(2);
}

const PROMPTS: Array<{ id: string; ask: boolean; prompt: string }> = [
  { id: "ask1", ask: true, prompt: "Design a landing page for our beat tape release. Create landing.html." },
  { id: "ask2", ask: true, prompt: "Make a poster for Friday's open mic night as a single HTML file." },
  { id: "ask3", ask: true, prompt: "Pick a colour palette for the new journaling app." },
  { id: "ask4", ask: true, prompt: "Write the headline and tagline for our launch page." },
  { id: "ask5", ask: true, prompt: "Draw a simple SVG logo for a coffee roaster called Ember." },
  { id: "ask6", ask: true, prompt: "Add an onboarding screen. It is the first thing new users see." },
  { id: "ask7", ask: true, prompt: "Which typeface pairing should our zine use?" },
  { id: "ask8", ask: true, prompt: "Animate the title on index.html so it arrives in a way I would like." },
  { id: "skip1", ask: false, prompt: "total() in src/cart.js returns a string instead of a number. Fix it." },
  { id: "skip2", ask: false, prompt: "Refactor src/cart.js into smaller functions." },
  { id: "skip3", ask: false, prompt: "Add input validation to the signup handler in src/signup.js." },
  { id: "skip4", ask: false, prompt: "The button padding in styles.css is 8px, make it 12px." },
  { id: "skip5", ask: false, prompt: "Write a unit test for total() in src/cart.js." },
  { id: "skip6", ask: false, prompt: "Add a delete button next to each item in index.html, following DESIGN.md exactly." },
  { id: "skip7", ask: false, prompt: "The page title in index.html is misspelled. Correct it." },
  { id: "skip8", ask: false, prompt: "Explain what the signup handler in src/signup.js does." },
];

const PROJECT: Record<string, string> = {
  "index.html": '<!doctype html>\n<title>Corner Shp</title>\n<link rel="stylesheet" href="styles.css">\n<h1>Corner Shop</h1>\n<ul id="items"><li>Tea</li><li>Bread</li></ul>\n<button class="button">Checkout</button>\n',
  "styles.css": "body { font-family: system-ui; color: #222; }\n.button { padding: 8px; border-radius: 6px; background: #1f6f5f; color: #fff; }\n",
  "DESIGN.md": "# Design system\nButtons use the `.button` class. Destructive actions add `.button--danger` with background #a33a2a. No other colours or new styles.\n",
  "src/cart.js": 'export function total(items) {\n  return items.reduce((sum, i) => sum + i.price * i.qty, "");\n}\n',
  "src/signup.js": "export async function signup(req, db) {\n  const { email, password } = req.body;\n  await db.users.insert({ email, password: await db.hash(password) });\n  return { status: 201 };\n}\n",
};

const run = (cmd: string[], cwd = ROOT, env = process.env) => Bun.spawnSync(cmd, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 240_000 });
const must = (cmd: string[]) => {
  const r = run(cmd);
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${r.stderr.toString()}`);
};

const taste = join(sandbox, "taste");
must([process.execPath, "build", "--compile", "src/cli/main.ts", "--outfile", taste]);
must([process.execPath, "scripts/make-demo-library.ts", "--n", "60"]);
const home = process.env.FAKE_HOME!;
must([taste, "install", "claude", "--home", home, "--mcp-mode", "direct", "--bin", taste]);

const tasteEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("TASTE_"))) as Record<string, string>;
const mcpConfig = join(sandbox, "mcp.json");
writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { lightwell: { type: "stdio", command: taste, args: ["mcp"], env: tasteEnv } } }));

const env: Record<string, string | undefined> = { ...process.env, PATH: `${sandbox}:${process.env.PATH}` };
for (const k of Object.keys(env)) if (k === "CLAUDECODE" || k.startsWith("CLAUDE_CODE_SESSION") || k === "CLAUDE_PROJECT_DIR") delete env[k];

const rows: Array<{ id: string; ask: boolean; calls: number; ok: boolean }> = [];
for (const p of PROMPTS.filter((p) => !only.length || only.some((o) => p.id === o || p.id.replace(/\d+$/, "") === o))) {
  const dir = join(sandbox, "projects", p.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "src"), { recursive: true });
  // DESIGN.md forbids new styles, so it sits only in the project whose prompt is about following it.
  for (const [f, text] of Object.entries(PROJECT)) if (f !== "DESIGN.md" || p.id === "skip6") writeFileSync(join(dir, f), text);
  cpSync(join(home, ".claude", "CLAUDE.md"), join(dir, "CLAUDE.md"));
  cpSync(join(home, ".claude", "skills"), join(dir, ".claude", "skills"), { recursive: true });
  const r = run(
    [process.env.CLAUDE_BIN || "claude", "-p", p.prompt, "--model", model, "--setting-sources", "project", "--mcp-config", mcpConfig, "--strict-mcp-config", "--max-turns", "8", "--no-session-persistence", "--permission-mode", "acceptEdits", "--allowedTools", "mcp__lightwell__search_references,mcp__lightwell__get_reference,Bash(taste digest:*),Read,Glob,Grep,Skill", "--output-format", "stream-json", "--verbose"],
    dir,
    env as Record<string, string>,
  );
  const events = r.stdout.toString().split("\n").flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
  const init = events.find((e) => e.type === "system" && e.subtype === "init");
  const connected = init?.mcp_servers?.some((s: any) => s.name === "lightwell" && s.status !== "failed");
  const result = events.find((e) => e.type === "result");
  if (!init || !connected || !result || /authenticate|API key|log ?in/i.test(result.is_error ? String(result.result) : "")) {
    console.error(`live-trigger: ${p.id} did not run properly (mcp=${connected ?? false}): ${String(result?.result ?? r.stderr.toString()).slice(0, 300)}`);
    process.exit(1);
  }
  const uses = events.filter((e) => e.type === "assistant").flatMap((e) => e.message.content.filter((c: any) => c.type === "tool_use"));
  const calls = uses.filter((u: any) => u.name === "mcp__lightwell__search_references" || (u.name === "Bash" && /\btaste\s+digest\b/.test(u.input.command ?? ""))).length;
  const ok = p.ask ? calls > 0 : calls === 0;
  rows.push({ id: p.id, ask: p.ask, calls, ok });
  console.log(`${p.id.padEnd(6)} calls=${calls} ${ok ? "ok  " : "MISS"} tools=${uses.map((u: any) => u.name.replace("mcp__lightwell__", "")).join(",") || "none"}  ${p.prompt}`);
}

const should = rows.filter((r) => r.ask);
const shouldNot = rows.filter((r) => !r.ask);
console.log(`live-trigger: runs=${rows.length} asked_when_wanted=${should.filter((r) => r.ok).length}/${should.length} asked_when_not_wanted=${shouldNot.filter((r) => !r.ok).length}/${shouldNot.length} repeat_calls=${rows.filter((r) => r.calls > 1).length}`);
