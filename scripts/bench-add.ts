// Times `taste add` end to end (process start included) in a throwaway sandbox.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const argv = process.argv.slice(2);
const n = Number(argv[argv.indexOf("--n") + 1] || 30);
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
if (!existsSync(bin)) {
  console.error(`bench-add: ${bin} not found, run scripts/build.sh first`);
  process.exit(1);
}

const base = process.env.LW_SANDBOX_ROOT || tmpdir();
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, "lw-bench-add-"));
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
Object.assign(env, {
  TASTE_HOME: join(root, "lib"),
  TASTE_STATE: join(root, "state"),
  TASTE_CACHE: join(root, "cache"),
  TASTE_LOGS: join(root, "logs"),
});
for (const d of ["lib", "state", "cache", "logs", "src"]) mkdirSync(join(root, d), { recursive: true });

// Unique bytes per file: PNG decoders ignore data after IEND, but sha256 differs.
const files: string[] = [];
for (let i = 0; i < n; i++) {
  const f = join(root, "src", `bench-${i}.png`);
  copyFileSync(join(ROOT, "tests", "fixtures", "images", "dusk-grain-small.png"), f);
  appendFileSync(f, `bench-${i}-${crypto.randomUUID()}`);
  files.push(f);
}
writeFileSync(join(root, "src", "note.txt"), "x");

const times: number[] = [];
for (const f of files) {
  const t0 = performance.now();
  const p = Bun.spawnSync([bin, "add", f, "--json"], { env, stdout: "pipe", stderr: "pipe" });
  times.push(performance.now() - t0);
  if (p.exitCode !== 0) {
    console.error(`bench-add: add failed (${p.exitCode}): ${p.stderr.toString()}`);
    rmSync(root, { recursive: true, force: true });
    process.exit(1);
  }
}
rmSync(root, { recursive: true, force: true });

times.sort((a, b) => a - b);
const p95 = times[Math.min(times.length - 1, Math.ceil(0.95 * times.length) - 1)]!;
const ok = p95 < 300;
console.log(`add_p95_ms=${Math.round(p95)} ${ok ? "PASS" : "FAIL"} (n < 300)`);
process.exit(ok ? 0 : 1);
