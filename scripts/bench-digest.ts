// Times a digest two ways on a synthetic library: through a running daemon, and as a fresh `taste digest --no-daemon`
// process (the fallback a hook uses when the daemon is down).
//   bun scripts/bench-digest.ts --frames 500 --n 50
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const argv = process.argv.slice(2);
const flag = (name: string, def: number) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? def : Number(argv[i + 1]);
};
const frames = flag("frames", 500);
const n = flag("n", 50);
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
if (!existsSync(bin)) {
  console.error(`bench-digest: ${bin} not found, run scripts/build.sh first`);
  process.exit(1);
}

const freePort = () =>
  new Promise<number>((res, rej) => {
    const s = createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => res(p));
    });
  });

const base = process.env.LW_SANDBOX_ROOT || tmpdir();
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, "lw-bench-digest-"));
for (const d of ["lib", "state", "cache", "logs"]) mkdirSync(join(root, d), { recursive: true });
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
Object.assign(env, { TASTE_HOME: join(root, "lib"), TASTE_STATE: join(root, "state"), TASTE_CACHE: join(root, "cache"), TASTE_LOGS: join(root, "logs"), TASTE_PORT: String(await freePort()), TASTE_NO_ENRICH: "1" });

const made = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "make-demo-library.ts"), "--n", String(frames)], { env, stdout: "pipe", stderr: "pipe" });
if (made.exitCode !== 0) {
  console.error(`bench-digest: could not build the demo library: ${made.stderr.toString()}`);
  rmSync(root, { recursive: true, force: true });
  process.exit(1);
}

const PROMPTS = [
  "design a warm landing page hero for the beat tape",
  "make the onboarding screen feel calmer",
  "new logo and wordmark for the game menu",
  "style the dashboard cards with a dusk palette",
  "write a headline and tagline for the poster",
  "redesign the paywall so it feels quiet and muted",
  "an icon set with grainy texture",
  "mockup of the settings screen in dark mode",
  "what colour palette suits a cool clean layout",
  "typography for the checkout page",
];

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(0.95 * xs.length) - 1)]!;

// Fallback first, while no daemon is running: the cold cache path every hook falls back to.
const fallback: number[] = [];
for (let i = 0; i < n; i++) {
  const t0 = performance.now();
  const r = Bun.spawnSync([bin, "digest", "--for", PROMPTS[i % PROMPTS.length]!, "--harness", "claude-code", "--no-daemon", "--save", "--json"], { env, stdout: "pipe", stderr: "pipe" });
  fallback.push(performance.now() - t0);
  if (r.exitCode !== 0) {
    console.error(`bench-digest: digest failed (${r.exitCode}): ${r.stderr.toString()}`);
    rmSync(root, { recursive: true, force: true });
    process.exit(1);
  }
}

const daemon = Bun.spawn([bin, "daemon", "run"], { env, stdout: "ignore", stderr: "ignore" });
let port = 0;
const deadline = Date.now() + 20_000;
while (Date.now() < deadline && !port) {
  try {
    const info = JSON.parse(readFileSync(join(root, "state", "daemon.json"), "utf8"));
    if ((await fetch(`http://127.0.0.1:${info.port}/health`)).ok) port = info.port;
  } catch {
    await Bun.sleep(50);
  }
}
const finish = (code: number): never => {
  daemon.kill("SIGTERM");
  rmSync(root, { recursive: true, force: true });
  process.exit(code);
};
if (!port) {
  console.error("bench-digest: the daemon did not start");
  finish(1);
}
const token = readFileSync(join(root, "state", "token"), "utf8").trim();
const viaDaemon: number[] = [];
let empty = 0;
for (let i = 0; i < n + 5; i++) {
  const t0 = performance.now();
  const res = await fetch(`http://127.0.0.1:${port}/api/digest`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "x-lightwell": "1", "content-type": "application/json" },
    body: JSON.stringify({ prompt: PROMPTS[i % PROMPTS.length], harness: "claude-code", event: "UserPromptSubmit", session: "bench", cwd: "/tmp" }),
  });
  const body = (await res.json()) as { text: string };
  const ms = performance.now() - t0;
  if (i >= 5) viaDaemon.push(ms);
  if (!body.text) empty++;
}

const a = p95(viaDaemon);
const b = p95(fallback);
console.error(`bench-digest: ${frames} frames, ${n} runs each, ${empty} empty sheets; daemon p50 ${Math.round([...viaDaemon].sort((x, y) => x - y)[Math.floor(n / 2)]!)} ms, fallback p50 ${Math.round([...fallback].sort((x, y) => x - y)[Math.floor(n / 2)]!)} ms`);
const ok = a < 250 && b < 700 && empty === 0;
console.log(`digest_daemon_p95_ms=${Math.round(a)} digest_fallback_p95_ms=${Math.round(b)} ${ok ? "PASS" : "FAIL"} (a < 250, b < 700)`);
finish(ok ? 0 : 1);
