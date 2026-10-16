// Cold-start cost of the compiled CLI (risk A6). One warm-up call is discarded: a freshly built binary pays a one-off first-run cost.
//   bun scripts/bench-start.ts --n 50                 -> start_p95_ms=<n> PASS (n < 150)
//   bun scripts/bench-start.ts --n 50 --frames 5000   also times `taste search` on a library of that size
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serializeFrame } from "../src/core/frame.ts";
import { ulid } from "../src/core/ids.ts";

const ROOT = resolve(import.meta.dir, "..");
const argv = process.argv.slice(2);
const arg = (name: string, fallback: number) => {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : Number(argv[i + 1]);
};
const n = arg("--n", 50);
const frames = arg("--frames", 0);
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
if (!existsSync(bin)) {
  console.error(`bench-start: ${bin} not found, run scripts/build.sh first`);
  process.exit(1);
}

const base = process.env.LW_SANDBOX_ROOT || tmpdir();
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, "lw-bench-start-"));
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
Object.assign(env, {
  TASTE_HOME: join(root, "lib"),
  TASTE_STATE: join(root, "state"),
  TASTE_CACHE: join(root, "cache"),
  TASTE_LOGS: join(root, "logs"),
});
for (const d of ["lib/frames", "state", "cache", "logs"]) mkdirSync(join(root, d), { recursive: true });

function p95(times: number[]): number {
  const s = [...times].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]!;
}

function time(args: string[]): number {
  const t0 = performance.now();
  const p = Bun.spawnSync([bin, ...args], { env, stdout: "pipe", stderr: "pipe" });
  const ms = performance.now() - t0;
  if (p.exitCode !== 0) {
    console.error(`bench-start: taste ${args.join(" ")} exited ${p.exitCode}: ${p.stderr.toString()}`);
    rmSync(root, { recursive: true, force: true });
    process.exit(1);
  }
  return ms;
}

function run(args: string[]): number[] {
  time(args);
  return Array.from({ length: n }, () => time(args));
}

const start = p95(run(["version"]));
console.log(`start_p95_ms=${Math.round(start)} ${start < 150 ? "PASS" : "FAIL"} (n < 150)`);

let failed = start >= 150;
if (frames > 0) {
  const words = ["dusk", "warm", "grain", "quiet", "poster", "card", "wordmark", "night", "soft", "bold", "rose", "teal"];
  for (let i = 0; i < frames; i++) {
    const w = (k: number) => words[(i * 7 + k * 3) % words.length]!;
    const day = String(1 + (i % 28)).padStart(2, "0");
    const month = String(1 + (i % 12)).padStart(2, "0");
    const id = `2026-${month}-${day}-frame-${i}`;
    const fm = {
      lightwell: 1,
      uid: ulid(1_760_000_000_000 + i),
      title: `${w(0)} ${w(1)} ${i}`,
      title_by: "auto",
      type: "image",
      state: "fixed",
      captured_at: `2026-${month}-${day}T10:00:00+01:00`,
      captured_via: "import",
      palette: ["#2a1f2e", "#d9a066"],
      palette_names: ["aubergine", "ochre"],
      light: { temperature: 0.7, brightness: 0.4, grain: 0.5, saturation: 0.4 },
      mood: [w(2), w(3), w(4)],
      tags: [w(5), w(6)],
      cloud: "off",
      enrich: { version: 1, done: true, stages: {} },
    };
    writeFileSync(join(root, "lib", "frames", `${id}.md`), serializeFrame(fm, `# ${fm.title}\n\n## Text seen\n${w(7)} ${w(8)} ${w(9)}\n`));
  }
  const t0 = performance.now();
  time(["reindex"]);
  console.log(`reindex_ms=${Math.round(performance.now() - t0)} frames=${frames}`);
  const search = p95(run(["search", "warm dusk", "--json", "--limit", "8"]));
  const list = p95(run(["list", "--json", "--limit", "5"]));
  console.log(`search_cold_p95_ms=${Math.round(search)} list_cold_p95_ms=${Math.round(list)} frames=${frames}`);
  failed = failed || search >= 150;
}

rmSync(root, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
