import { Database } from "bun:sqlite";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Spike S4 / A6: cold-start cost of a compiled bun binary, bare and with a 5,000-row SQLite read.
const root = resolve(import.meta.dir, "../..");
const work = mkdtempSync(join(tmpdir(), "lightwell-s4-"));
const RUNS = Number(process.env.S4_RUNS ?? 50);

const words = ["dusk", "grain", "rose", "cool", "menu", "poster", "light", "paper", "warm", "wordmark", "card", "gradient", "night", "quiet"];
const dbPath = join(work, "cache.db");
const db = new Database(dbPath);
db.run("PRAGMA journal_mode = WAL");
db.run("CREATE TABLE frames (uid TEXT PRIMARY KEY, title TEXT, body TEXT)");
db.run("CREATE VIRTUAL TABLE frames_fts USING fts5(title, body, content='frames', content_rowid='rowid', tokenize='porter unicode61')");
const insert = db.prepare("INSERT INTO frames (uid, title, body) VALUES (?, ?, ?)");
db.transaction(() => {
  for (let i = 0; i < 5000; i++) {
    const pick = (n: number) => Array.from({ length: n }, (_, k) => words[(i * 7 + k * 3) % words.length]).join(" ");
    insert.run(`f${i}`, `${pick(3)} ${i}`, pick(40));
  }
})();
db.run("INSERT INTO frames_fts(rowid, title, body) SELECT rowid, title, body FROM frames");
db.close();

function build(entry: string, out: string) {
  const r = Bun.spawnSync(["bun", "build", "--compile", "--minify", entry, "--outfile", out], { cwd: root });
  if (r.exitCode !== 0) throw new Error(`bun build failed: ${r.stderr.toString()}`);
}

const bareSrc = join(work, "bare.ts");
writeFileSync(bareSrc, 'console.log("lightwell 0.0.0");\n');
const bare = join(work, "bare");
const hook = join(work, "hook");
build(bareSrc, bare);
build(join(root, "scripts/spikes/s4-stub-hook.ts"), hook);

async function run(cmd: string[], stdin?: string): Promise<number> {
  const start = performance.now();
  const proc = Bun.spawn(cmd, { stdin: stdin ? new Blob([stdin]) : "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, S4_DB: dbPath } });
  await new Response(proc.stdout).text();
  const code = await proc.exited;
  if (code !== 0) throw new Error(`${cmd[0]} exited ${code}`);
  return performance.now() - start;
}

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  return `n=${values.length} p50_ms=${at(50).toFixed(0)} p95_ms=${at(95).toFixed(0)} max_ms=${sorted[sorted.length - 1].toFixed(0)}`;
}

const targets: [string, string[], string?][] = [
  ["bare compiled stub (console.log)", [bare]],
  ["compiled hook stub (5,000-row sqlite + FTS)", [hook], JSON.stringify({ prompt: "warm dusk card for the game menu", cwd: "/tmp" })],
];
const taste = join(root, "dist", "taste");
if (existsSync(taste)) targets.push(["dist/taste version", [taste, "version"]]);

console.log(`bun ${Bun.version} work=${work}`);
for (const [label, cmd, stdin] of targets) {
  const samples: number[] = [];
  for (let i = 0; i < RUNS; i++) samples.push(await run(cmd, stdin));
  console.log(`${label}: ${stats(samples)}`);
}
