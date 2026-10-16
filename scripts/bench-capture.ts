// Invoke-to-confirmation times for the capture clients, in a throwaway sandbox (process start included).
//   native host   spawn `taste native-host`, send one page message, wait for the reply
//   app           `Lightwell --simulate capture-region --no-ui`: mark_ms is file ready to mark decided, add_ms is the taste add inside it
//   raycast       the script with a line of text
//   finder        not measured: the Quick Action was replaced by NSServices in Lightwell.app
// The extension's own numbers come from tests/ui/extension.test.mjs.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const argv = process.argv.slice(2);
const n = Number(argv[argv.indexOf("--n") + 1] || 30);
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
const agent = join(ROOT, "dist", "Lightwell.app", "Contents", "MacOS", "Lightwell");
for (const f of [bin, agent]) {
  if (!existsSync(f)) {
    console.error(`bench-capture: ${f} not found, run scripts/build.sh and scripts/build-app.sh first`);
    process.exit(1);
  }
}

const root = mkdtempSync(join(process.env.LW_SANDBOX_ROOT || tmpdir(), "lw-bench-capture-"));
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
Object.assign(env, { TASTE_HOME: join(root, "lib"), TASTE_STATE: join(root, "state"), TASTE_CACHE: join(root, "cache"), TASTE_LOGS: join(root, "logs"), TASTE_BIN: bin });
const fakeHome = join(root, "home");
for (const d of ["lib", "state", "cache", "logs", "src", "home"]) mkdirSync(join(root, d), { recursive: true });

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(0.95 * xs.length) - 1)]!;
const p50 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const unique = (i: number) => {
  const f = join(root, "src", `cap-${i}.png`);
  copyFileSync(join(ROOT, "tests", "fixtures", "images", "dusk-grain-small.png"), f);
  appendFileSync(f, `bench-${i}-${crypto.randomUUID()}`);
  return f;
};
const lenPrefixed = (o: unknown) => {
  const body = Buffer.from(JSON.stringify(o));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length, 0);
  return Buffer.concat([head, body]);
};

// The first call after a fresh build pays macOS's one-off checks; warm it so the numbers describe daily use.
Bun.spawnSync([bin, "version"], { env });
Bun.spawnSync([agent, "--self-test"], { env });

const host: number[] = [];
const { EXTENSION_ORIGIN } = await import("../src/native-host/identity.ts");
for (let i = 0; i < n; i++) {
  const t0 = performance.now();
  const p = Bun.spawnSync([bin, "native-host", EXTENSION_ORIGIN], {
    env,
    stdin: lenPrefixed({ v: 1, kind: "page", url: `https://example.com/bench/${i}`, title: `Bench ${i}`, text: "", src: "", page_url: `https://example.com/bench/${i}`, og_image: "", shot_b64: null }),
    stdout: "pipe",
    stderr: "pipe",
  });
  host.push(performance.now() - t0);
  if (JSON.parse(p.stdout.subarray(4).toString()).ok !== true) throw new Error("native host did not keep the page");
}

const mark: number[] = [];
const add: number[] = [];
for (let i = 0; i < n; i++) {
  const p = Bun.spawnSync([agent, "--simulate", "capture-region", "--file", unique(i), "--no-ui"], { env, stdout: "pipe", stderr: "pipe" });
  const j = JSON.parse(p.stdout.toString().trim().split("\n").pop()!);
  if (!j.kept) throw new Error(`agent did not keep: ${p.stdout}`);
  mark.push(j.mark_ms);
  add.push(j.add_ms);
}

const raycast: number[] = [];
for (let i = 0; i < n; i++) {
  const t0 = performance.now();
  const p = Bun.spawnSync(["/bin/bash", join(ROOT, "integrations", "raycast", "keep-in-lightwell.sh"), `bench line ${i} ${crypto.randomUUID()}`], { env, stdout: "pipe", stderr: "pipe" });
  raycast.push(performance.now() - t0);
  if (p.exitCode !== 0) throw new Error(`raycast script failed: ${p.stdout}`);
}

rmSync(root, { recursive: true, force: true });

const r = (xs: number[]) => Math.round(p95(xs));
const ok = r(host) < 1000 && r(mark) < 300 && r(raycast) < 1000;
console.log(`capture_p95_ms host=${r(host)} agent_mark=${r(mark)} agent_add=${r(add)} raycast=${r(raycast)} finder=skipped (p50 host=${Math.round(p50(host))} agent_mark=${Math.round(p50(mark))} raycast=${Math.round(p50(raycast))}) ${ok ? "PASS" : "FAIL"} (host < 1000, agent mark < 300, raycast < 1000)`);
process.exit(ok ? 0 : 1);
