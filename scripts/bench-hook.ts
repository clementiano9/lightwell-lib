// Times `taste hook claude-prompt` end to end (process start included) on a synthetic library, with the daemon down
// (cache fallback) and up (daemon answers).
//   bun scripts/bench-hook.ts --n 50 [--frames 200]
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
const n = flag("n", 50);
const frames = flag("frames", 200);
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
if (!existsSync(bin)) {
  console.error(`bench-hook: ${bin} not found, run scripts/build.sh first`);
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
const root = mkdtempSync(join(base, "lw-bench-hook-"));
for (const d of ["lib", "state", "cache", "logs"]) mkdirSync(join(root, d), { recursive: true });
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
Object.assign(env, { TASTE_HOME: join(root, "lib"), TASTE_STATE: join(root, "state"), TASTE_CACHE: join(root, "cache"), TASTE_LOGS: join(root, "logs"), TASTE_PORT: String(await freePort()), TASTE_NO_ENRICH: "1" });

const made = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "make-demo-library.ts"), "--n", String(frames)], { env, stdout: "pipe", stderr: "pipe" });
if (made.exitCode !== 0) {
  console.error(`bench-hook: could not build the demo library: ${made.stderr.toString()}`);
  rmSync(root, { recursive: true, force: true });
  process.exit(1);
}

const DESIGN = [
  "design a warm landing page hero for the beat tape",
  "make the onboarding screen feel calmer",
  "new logo and wordmark for the game menu",
  "style the dashboard cards with a dusk palette",
  "write a headline and tagline for the poster",
  "redesign the paywall so it feels quiet and muted",
  "an icon set with grainy texture",
  "mockup of the settings screen in dark mode",
];
const OTHER = ["fix the failing sql migration in the users table", "why is the build failing on CI", "write a unit test for the retry queue"];
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(0.95 * xs.length) - 1)]!;

function once(prompt: string): { ms: number; out: string; code: number } {
  const input = JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt, session_id: `bench-${Bun.randomUUIDv7()}`, cwd: "/tmp" });
  const t0 = performance.now();
  const r = Bun.spawnSync([bin, "hook", "claude-prompt"], { env, stdin: new TextEncoder().encode(input), stdout: "pipe", stderr: "pipe" });
  return { ms: performance.now() - t0, out: r.stdout.toString(), code: r.exitCode ?? 1 };
}

function series(prompts: string[], expectOutput: boolean): { times: number[]; bad: number } {
  const times: number[] = [];
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const r = once(prompts[i % prompts.length]!);
    times.push(r.ms);
    if (r.code !== 0 || (r.out.length > 0) !== expectOutput) bad++;
  }
  return { times, bad };
}

once(DESIGN[0]!); // the first run of a freshly built binary pays a one-off cost
const down = series(DESIGN, true);
const silent = series(OTHER, false);

const daemon = Bun.spawn([bin, "daemon", "run"], { env, stdout: "ignore", stderr: "ignore" });
const finish = (code: number): never => {
  daemon.kill("SIGTERM");
  rmSync(root, { recursive: true, force: true });
  process.exit(code);
};
let up = false;
const deadline = Date.now() + 20_000;
while (Date.now() < deadline && !up) {
  try {
    const info = JSON.parse(readFileSync(join(root, "state", "daemon.json"), "utf8"));
    up = (await fetch(`http://127.0.0.1:${info.port}/health`)).ok;
  } catch {
    await Bun.sleep(50);
  }
}
if (!up) {
  console.error("bench-hook: the daemon did not start");
  finish(1);
}
for (let i = 0; i < 3; i++) once(DESIGN[i]!);
const upRun = series(DESIGN, true);
// A long prompt no keyword catches also asks the daemon's sentence-vector stage; this is what that costs the owner on every such prompt.
for (let i = 0; i < 3; i++) once(OTHER[i % OTHER.length]!);
const silentUp = series(OTHER, false);

const a = p95(upRun.times);
const b = p95(down.times);
const c = p95(silentUp.times);
const bad = up ? upRun.bad + down.bad + silent.bad + silentUp.bad : 1;
console.error(`bench-hook: ${frames} frames, ${n} runs each; down p50 ${Math.round([...down.times].sort((x, y) => x - y)[Math.floor(n / 2)]!)} ms, up p50 ${Math.round([...upRun.times].sort((x, y) => x - y)[Math.floor(n / 2)]!)} ms, silent p95 ${Math.round(p95(silent.times))} ms (daemon down) / ${Math.round(p95(silentUp.times))} ms (daemon up, second gate stage asked), unexpected outputs ${bad}`);
const ok = a < 1000 && b < 1000 && c < 1000 && bad === 0;
console.log(`hook_p95_ms_up=${Math.round(a)} hook_p95_ms_down=${Math.round(b)} hook_p95_ms_silent_up=${Math.round(c)} ${ok ? "PASS" : "FAIL"} (a, b, c < 1000)`);
finish(ok ? 0 : 1);
