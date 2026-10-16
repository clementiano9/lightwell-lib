// Risk A8: the daemon (with its enrichment worker), three CLI writers and twenty hook-style readers all use the
// same SQLite cache and the same frame files for a while. Expect 0 SQLITE_BUSY and no lost capture.
//   bun scripts/soak.ts [--seconds 60] [--frames 200] [--synthetic]
// --synthetic swaps the real enrichment pipeline for a stand-in that patches palette and mood after a short delay.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Database } from "bun:sqlite";
import { createServer } from "node:net";
import { applyDaemonPatch } from "../src/core/merge.ts";
import { resolvePaths } from "../src/core/paths.ts";
import { startDaemon } from "../src/daemon/server.ts";

const ROOT = resolve(import.meta.dir, "..");
const argv = process.argv.slice(2);
const num = (name: string, def: number) => (argv.includes(`--${name}`) ? Number(argv[argv.indexOf(`--${name}`) + 1]) : def);
const seconds = num("seconds", 60);
const demoFrames = num("frames", 200);
const synthetic = argv.includes("--synthetic");
const bin = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
if (!existsSync(bin)) {
  console.error(`soak: ${bin} not found, run scripts/build.sh first`);
  process.exit(1);
}

const base = process.env.LW_SANDBOX_ROOT || tmpdir();
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, "lw-soak-"));
for (const d of ["lib", "state", "cache", "logs", "src"]) mkdirSync(join(root, d), { recursive: true });
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
Object.assign(env, { TASTE_HOME: join(root, "lib"), TASTE_STATE: join(root, "state"), TASTE_CACHE: join(root, "cache"), TASTE_LOGS: join(root, "logs") });

const made = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "make-demo-library.ts"), "--n", String(demoFrames)], { env, stdout: "pipe", stderr: "pipe" });
if (made.exitCode !== 0) {
  console.error(`soak: demo library failed: ${made.stderr.toString()}`);
  process.exit(1);
}

const freePort = () =>
  new Promise<number>((res, rej) => {
    const srv = createServer();
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", () => {
      const p = (srv.address() as { port: number }).port;
      srv.close(() => res(p));
    });
  });
const port = await freePort();
const daemonLog: string[] = [];
const paths = resolvePaths(env);
let daemonProc: ReturnType<typeof Bun.spawn> | null = null;
let stopInProcess: (() => Promise<void>) | null = null;
let enricherName = "pipeline";

if (synthetic) {
  enricherName = "synthetic";
  const handle = await startDaemon({
    paths,
    port,
    log: (m) => daemonLog.push(m),
    enricher: {
      name: "synthetic",
      enrich: async (p, rel) => {
        await Bun.sleep(30);
        applyDaemonPatch(join(p.library, rel), { state: "fixed", palette: ["#d9a066", "#2a1f2e"], mood: ["warm", "soft"], summary: "synthetic pass", enrich: { version: 1, done: true, stages: { palette: "ok" } } });
      },
    },
  });
  stopInProcess = () => handle.stop();
} else {
  daemonProc = Bun.spawn([bin, "daemon", "run"], { env: { ...env, TASTE_PORT: String(port) }, stdout: "pipe", stderr: "pipe" });
  const pump = async (s: ReadableStream<Uint8Array>) => {
    for await (const chunk of s) daemonLog.push(new TextDecoder().decode(chunk));
  };
  void pump(daemonProc.stdout as ReadableStream<Uint8Array>);
  void pump(daemonProc.stderr as ReadableStream<Uint8Array>);
}

let up = false;
for (let i = 0; i < 200 && !up; i++) {
  try {
    const info = JSON.parse(readFileSync(join(root, "state", "daemon.json"), "utf8"));
    up = (await fetch(`http://127.0.0.1:${info.port}/health`)).ok;
  } catch {
    await Bun.sleep(50);
  }
}
if (!up) {
  console.error(`soak: the daemon did not start\n${daemonLog.join("")}`);
  process.exit(1);
}
const token = readFileSync(join(root, "state", "token"), "utf8").trim();

const stats = { adds: 0, addFailures: 0, edits: 0, editFailures: 0, digestsCli: 0, digestsHttp: 0, readerFailures: 0, httpNon2xx: 0, busy: 0 };
const problems: string[] = [];
const BUSY = /SQLITE_BUSY|database is locked|SQLiteError/i;
const scan = (where: string, text: string) => {
  if (BUSY.test(text)) {
    stats.busy++;
    problems.push(`${where}: ${text.trim().split("\n")[0]}`);
  }
};

const deadline = Date.now() + seconds * 1000;
const alive = () => Date.now() < deadline;
async function taste(args: string[]): Promise<{ code: number; out: string }> {
  const p = Bun.spawn([bin, ...args], { env: { ...env, TASTE_PORT: String(port) }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  scan(`taste ${args[0]}`, err);
  if (code !== 0 && code !== 7 && !BUSY.test(err)) problems.push(`taste ${args.join(" ").slice(0, 60)} exited ${code}: ${err.trim().slice(0, 120)}`);
  return { code, out };
}

const uids = (): string[] => {
  const db = new Database(join(root, "cache", "index.sqlite"), { readonly: true });
  try {
    return (db.query("SELECT uid FROM frames ORDER BY RANDOM() LIMIT 40").all() as Array<{ uid: string }>).map((r) => r.uid);
  } finally {
    db.close();
  }
};
let pool = uids();

const PROMPTS = ["design a warm landing page hero", "make the onboarding screen feel calmer", "new logo and wordmark for the game menu", "style the dashboard cards with a dusk palette", "typography for the checkout page", "a poster with grainy texture"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Writer 1: new captures (images with unique bytes, and text).
async function adder(id: number) {
  let i = 0;
  while (alive()) {
    const file = join(root, "src", `w${id}-${i}.png`);
    copyFileSync(join(ROOT, "tests", "fixtures", "images", "dusk-grain-small.png"), file);
    appendFileSync(file, `soak-${id}-${i}-${crypto.randomUUID()}`);
    const r = i % 3 === 2 ? await taste(["add", "--text", `soak note ${id}-${i} ${crypto.randomUUID()}`, "--json"]) : await taste(["add", file, "--json"]);
    r.code === 0 ? stats.adds++ : stats.addFailures++;
    i++;
    await sleep(40);
  }
}

// Writer 2: owner edits on existing frames.
async function editor() {
  let i = 0;
  while (alive()) {
    const uid = pool[i % pool.length]!;
    const r = i % 2 === 0 ? await taste(["note", uid, `soak edit ${i}`]) : await taste(["tag", uid, `+soak${i % 5}`]);
    r.code === 0 || r.code === 7 ? stats.edits++ : stats.editFailures++;
    i++;
    await sleep(30);
  }
}

// Writer 3: feedback, group changes and the occasional full reindex.
async function curator() {
  let i = 0;
  while (alive()) {
    const uid = pool[(i * 7) % pool.length]!;
    const args = i % 9 === 8 ? ["reindex", "--json"] : i % 2 === 0 ? ["feedback", uid, "used"] : ["strip", uid, "+soak-group"];
    const r = await taste(args);
    r.code === 0 || r.code === 10 ? stats.edits++ : stats.editFailures++;
    i++;
    await sleep(40);
  }
}

// Hook-style readers: half answer from the cache like a hook with the daemon down, half ask the daemon.
async function reader(id: number) {
  let i = id;
  while (alive()) {
    const prompt = PROMPTS[i % PROMPTS.length]!;
    if (id % 2 === 0) {
      const r = await taste(["digest", "--for", prompt, "--harness", "claude-code", "--no-daemon", "--save", "--json"]);
      r.code === 0 && JSON.parse(r.out).text ? stats.digestsCli++ : stats.readerFailures++;
    } else {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/digest`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "x-lightwell": "1", "content-type": "application/json" },
          body: JSON.stringify({ prompt, harness: "claude-code", event: "UserPromptSubmit", session: `soak-${id}`, cwd: "/tmp" }),
        });
        const text = await res.text();
        scan("http digest", text);
        if (res.status === 200) stats.digestsHttp++;
        else {
          stats.httpNon2xx++;
          problems.push(`digest ${res.status}: ${text.slice(0, 120)}`);
        }
      } catch (e) {
        stats.readerFailures++;
        problems.push(`http digest: ${(e as Error).message}`);
      }
    }
    i++;
    await sleep(100 + ((id * 37 + i * 11) % 150));
  }
}

const refresher = setInterval(() => {
  try {
    pool = uids();
  } catch {
    /* keep the old pool */
  }
}, 5000);

console.error(`soak: ${seconds} s, 1 daemon (${enricherName} worker), 3 CLI writers, 20 hook readers, ${demoFrames} demo frames`);
const t0 = Date.now();
await Promise.all([adder(1), editor(), curator(), ...Array.from({ length: 20 }, (_, i) => reader(i))]);
clearInterval(refresher);

// Let the worker settle, then check nothing was lost or damaged.
await sleep(1500);
const daemonText = daemonLog.join("");
scan("daemon log", daemonText);
if (stopInProcess) await stopInProcess();
else daemonProc?.kill("SIGTERM");
await daemonProc?.exited;

const frameFiles = readdirSync(join(root, "lib", "frames")).filter((f) => f.endsWith(".md")).length;
const doctor = Bun.spawnSync([bin, "doctor", "--json"], { env, stdout: "pipe", stderr: "pipe" });
const report = JSON.parse(doctor.stdout.toString() || "{}");
const db = new Database(join(root, "cache", "index.sqlite"), { readonly: true });
const integrity = (db.query("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
const cached = (db.query("SELECT count(*) AS n FROM frames").get() as { n: number }).n;
db.close();
const lost = demoFrames + stats.adds - frameFiles;
const ok = stats.busy === 0 && stats.addFailures === 0 && stats.editFailures === 0 && stats.readerFailures === 0 && stats.httpNon2xx === 0 && lost === 0 && integrity === "ok" && (report.library?.invalid?.length ?? 1) === 0;

console.error(JSON.stringify({ elapsed_s: Math.round((Date.now() - t0) / 1000), ...stats, frames_on_disk: frameFiles, frames_cached: cached, lost, integrity, doctor_invalid: report.library?.invalid?.length, enricher: enricherName }));
if (problems.length) console.error(problems.slice(0, 12).join("\n"));
console.log(`SOAK seconds=${seconds} writers=3 readers=20 sqlite_busy=${stats.busy} lost_captures=${lost} failures=${stats.addFailures + stats.editFailures + stats.readerFailures + stats.httpNon2xx} ${ok ? "PASS" : "FAIL"}`);
rmSync(root, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
