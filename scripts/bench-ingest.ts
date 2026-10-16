// Times POST /api/clips against a real `taste daemon run` in a throwaway sandbox.
//   bun scripts/bench-ingest.ts --n 200 [--with-enrich]
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const argv = process.argv.slice(2);
const n = Number(argv[argv.indexOf("--n") + 1] || 200);
const withEnrich = argv.includes("--with-enrich");
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
if (!existsSync(bin)) {
  console.error(`bench-ingest: ${bin} not found, run scripts/build.sh first`);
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
const root = mkdtempSync(join(base, "lw-bench-ingest-"));
for (const d of ["lib", "state", "cache", "logs", "src"]) mkdirSync(join(root, d), { recursive: true });
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
Object.assign(env, {
  TASTE_HOME: join(root, "lib"),
  TASTE_STATE: join(root, "state"),
  TASTE_CACHE: join(root, "cache"),
  TASTE_LOGS: join(root, "logs"),
  TASTE_PORT: String(await freePort()),
});
if (!withEnrich) env.TASTE_NO_ENRICH = "1";

const daemon = Bun.spawn([bin, "daemon", "run"], { env, stdout: "ignore", stderr: "ignore" });
const cleanup = () => {
  daemon.kill("SIGTERM");
  rmSync(root, { recursive: true, force: true });
};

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
if (!port) {
  console.error("bench-ingest: the daemon did not start");
  cleanup();
  process.exit(1);
}
const token = readFileSync(join(root, "state", "token"), "utf8").trim();
const url = `http://127.0.0.1:${port}/api/clips`;
const post = async (body: unknown) => {
  const t0 = performance.now();
  const res = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "x-lightwell": "1", "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json()) as { uid?: string; duplicate?: boolean };
  return { ms: performance.now() - t0, status: res.status, json };
};

// Unique bytes per image: PNG decoders ignore data after IEND, but sha256 differs.
const imageFile = (i: number) => {
  const f = join(root, "src", `bench-${i}.png`);
  copyFileSync(join(ROOT, "tests", "fixtures", "images", "dusk-grain-small.png"), f);
  appendFileSync(f, `bench-${i}-${crypto.randomUUID()}`);
  return f;
};

const fresh = n - Math.min(20, Math.floor(n / 10));
const dupCount = n - fresh;
const times: number[] = [];
const sent: Array<{ body: unknown; uid: string }> = [];
let failures = 0;
for (let i = 0; i < fresh; i++) {
  const body = i % 10 < 4 ? { kind: "text", text: `bench note ${i} ${crypto.randomUUID()}` } : i % 10 < 7 ? { kind: "url", url: `https://bench.example.com/p/${i}-${crypto.randomUUID()}` } : { kind: "file", path: imageFile(i) };
  const r = await post(body);
  times.push(r.ms);
  if (r.status !== 202 || !r.json.uid) failures++;
  else sent.push({ body, uid: r.json.uid });
}
let dupOk = failures === 0;
for (let i = 0; i < dupCount; i++) {
  const prior = sent[(i * 7) % sent.length]!;
  const r = await post(prior.body);
  if (r.status !== 200 || r.json.duplicate !== true || r.json.uid !== prior.uid) dupOk = false;
}
cleanup();

times.sort((a, b) => a - b);
const p95 = times[Math.min(times.length - 1, Math.ceil(0.95 * times.length) - 1)]!;
const p50 = times[Math.floor(times.length / 2)]!;
console.error(`bench-ingest: ${fresh} new + ${dupCount} duplicate posts, p50 ${Math.round(p50)} ms, max ${Math.round(times[times.length - 1]!)} ms, ${failures} unexpected answers`);
const ok = p95 < 150 && dupOk;
console.log(`ingest_p95_ms=${Math.round(p95)} dup_ok=${dupOk} ${ok ? "PASS" : "FAIL"} (n < 150)`);
process.exit(ok ? 0 : 1);
