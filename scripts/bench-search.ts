// Search latency on a large library (PRD 11: p95 < 150 ms at 5,000 frames), measured on the compiled CLI.
//   bun scripts/bench-search.ts --frames 5000 [--n 60]
// Every measured query is new, so each run starts a fresh process and embeds its query (nothing is cached).
// The library is shared with other work on this Mac, so the verdict is the median of 3 rounds, each round's own p95 is printed.
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serializeFrame } from "../src/core/frame.ts";
import { ulid } from "../src/core/ids.ts";
import { moodFor } from "../src/enrich/light.ts";
import { paletteNames } from "../src/search/color.ts";
import { TEXT_MODEL, encodeVec } from "../src/search/vectors.ts";

const ROOT = resolve(import.meta.dir, "..");
const argv = process.argv.slice(2);
const arg = (name: string, fallback: number) => (argv.indexOf(name) === -1 ? fallback : Number(argv[argv.indexOf(name) + 1]));
const frames = arg("--frames", 5000);
const n = arg("--n", 60);
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
if (!existsSync(bin)) {
  console.error(`bench-search: ${bin} not found, run scripts/build.sh first`);
  process.exit(1);
}

const base = process.env.LW_SANDBOX_ROOT || tmpdir();
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, "lw-bench-search-"));
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
Object.assign(env, { TASTE_HOME: join(root, "lib"), TASTE_STATE: join(root, "state"), TASTE_CACHE: join(root, "cache"), TASTE_LOGS: join(root, "logs") });
for (const d of ["lib/frames", "state", "cache", "logs"]) mkdirSync(join(root, d), { recursive: true });

let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const words = ["dusk", "warm", "grain", "quiet", "poster", "card", "wordmark", "night", "soft", "bold", "rose", "teal", "paper", "menu", "game", "fox", "glass", "linen", "ember", "harbor"];
const palettes = [
  ["#2a1f2e", "#d9a066", "#f2d9b8"], ["#c58a90", "#ffffff"], ["#1f8a8a", "#f3ead3"], ["#0e0b16", "#4b3a5e"], ["#f2efe9", "#d8d2c8"],
  ["#6d8fad", "#b3cadd", "#ffffff"], ["#d12f2f", "#121212"], ["#9caf88", "#ecd8b8"], ["#8a4fd0", "#b7a4d8"], ["#d49a52", "#6b4a32"],
];

for (let i = 0; i < frames; i++) {
  const day = String(1 + (i % 28)).padStart(2, "0");
  const month = String(1 + (i % 12)).padStart(2, "0");
  const palette = pick(palettes);
  const light = { temperature: Math.round(rnd() * 100) / 100, brightness: Math.round(rnd() * 100) / 100, grain: Math.round(rnd() * 100) / 100, saturation: Math.round(rnd() * 100) / 100 };
  const fm = {
    lightwell: 1,
    uid: ulid(1_760_000_000_000 + i),
    title: `${pick(words)} ${pick(words)} ${i}`,
    title_by: "auto",
    type: i % 9 === 0 ? "text" : "image",
    state: "fixed",
    captured_at: `2026-${month}-${day}T10:00:00+01:00`,
    captured_via: "import",
    palette,
    palette_names: paletteNames(palette),
    light,
    mood: moodFor(light),
    tags: [pick(words), pick(words), pick(words)],
    summary: `Image; ${pick(words)} palette.`,
    cloud: "off",
    enrich: { version: 1, done: true, stages: {} },
  };
  writeFileSync(join(root, "lib", "frames", `2026-${month}-${day}-frame-${i}.md`), serializeFrame(fm, `# ${fm.title}\n\n## Text seen\n${pick(words)} ${pick(words)} ${pick(words)}\n`));
}

function run(args: string[]): number {
  const t0 = performance.now();
  const p = Bun.spawnSync([bin, ...args], { env, stdout: "pipe", stderr: "pipe" });
  const ms = performance.now() - t0;
  if (p.exitCode !== 0) {
    console.error(`bench-search: taste ${args.join(" ")} exited ${p.exitCode}: ${p.stderr.toString()}`);
    rmSync(root, { recursive: true, force: true });
    process.exit(1);
  }
  return ms;
}
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(0.95 * xs.length) - 1)]!;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

// Latency numbers are only meaningful on a quiet Mac: wait (at most 3 minutes) for the 1-minute load average to drop.
const quietBelow = arg("--quiet-load", 2.5);
for (let waited = 0; loadavg()[0]! > quietBelow && waited < 180; waited += 10) await Bun.sleep(10_000);
const load = loadavg()[0]!;
console.log(`load_average=${load.toFixed(1)}${load > quietBelow ? " (noisy: other work is running, expect inflated numbers)" : ""}`);

run(["reindex"]);
// Text vectors for every frame, so the semantic component is part of the measured path.
const db = new Database(join(root, "cache", "index.sqlite"));
const withVectors = !argv.includes("--no-vectors");
const insert = db.query("INSERT OR REPLACE INTO vectors(uid, kind, model, dims, v) VALUES (?, 'text', ?, 512, ?)");
db.exec("BEGIN");
for (const r of (withVectors ? db.query("SELECT uid FROM frames").all() : []) as Array<{ uid: string }>) {
  insert.run(r.uid, TEXT_MODEL, encodeVec(Float32Array.from({ length: 512 }, () => rnd() - 0.5)));
}
db.exec("COMMIT");
db.close();
run(["search", "warm", "--json", "--limit", "8"]);

const kinds: Array<[string, (i: number) => string]> = [
  ["words", (i) => `${words[i % words.length]} ${words[(i * 7 + 3) % words.length]} ${words[(i * 3 + 1) % words.length]}x${i}`],
  ["colour", (i) => `${["dusty rose", "teal", "ochre", "lavender", "sand"][i % 5]} ${words[(i * 5) % words.length]}${i}`],
  ["light", (i) => `${["warm", "cool", "dusk", "grainy", "muted"][i % 5]} ${words[(i * 11) % words.length]}${i}`],
];
const rounds = arg("--rounds", 3);
const roundP95: number[] = [];
let salt = 0;
for (let round = 1; round <= rounds; round++) {
  const all: number[] = [];
  const parts: string[] = [];
  for (const [name, make] of kinds) {
    const times = Array.from({ length: n }, (_, i) => run(["search", make(i + salt), "--json", "--limit", "8"]));
    all.push(...times);
    parts.push(`${name} median=${Math.round(median(times))}`);
  }
  salt += n;
  roundP95.push(p95(all));
  console.log(`round ${round}: ${parts.join(" ")} p95_ms=${Math.round(p95(all))}`);
}
const cachedQuery = ["search", "warm dusk", "--json", "--limit", "8"];
run(cachedQuery);
const cached = Array.from({ length: n }, () => run(cachedQuery));
console.log(`cached query: median_ms=${Math.round(median(cached))} p95_ms=${Math.round(p95(cached))}`);

const worst = median(roundP95);
if (argv.includes("--keep")) console.log(`kept ${root}`);
else rmSync(root, { recursive: true, force: true });
console.log(`search_p95_ms=${Math.round(worst)} ${worst < 150 ? "PASS" : "FAIL"} (n < 150) frames=${frames}`);
process.exit(worst < 150 ? 0 : 1);
