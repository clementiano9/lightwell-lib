// Seed retrieval test (M1-T13): imports ~/ai-projects/design-inspirations into a fresh sandbox, enriches it,
// and checks the queries in tests/fixtures/seed-queries.json.
//   bun scripts/seed-test.ts --mode notes     owner notes from seeds/design-inspirations.notes.json are imported too
//   bun scripts/seed-test.ts --mode bare      no notes: retrieval relies on what enrichment finds by itself
//   --keep keeps the sandbox, --seed <dir> reads another folder, --src runs the CLI from source. The last line is `SEED <mode> PASS` or `SEED <mode> FAIL`.
//   --against <library> --import-report <file> checks a library that was already imported and enriched (scripts/seed-real.sh): no sandbox, no import,
//   no enrichment, nothing deleted; the environment of the caller decides which state and cache folders are used, and the caller checks the source hashes.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const argv = process.argv.slice(2);
const flag = (name: string) => (argv.indexOf(name) === -1 ? undefined : argv[argv.indexOf(name) + 1]);
const mode = flag("--mode") ?? "notes";
if (mode !== "notes" && mode !== "bare") {
  console.error("usage: bun scripts/seed-test.ts --mode notes|bare [--keep] [--seed <dir>]");
  process.exit(2);
}
const keep = argv.includes("--keep");
const against = flag("--against");
const reportFile = flag("--import-report");
if (against && !reportFile) {
  console.error("usage: bun scripts/seed-test.ts --mode notes --against <library> --import-report <file>");
  process.exit(2);
}
const SEED = flag("--seed") ?? join(process.env.HOME!, "ai-projects", "design-inspirations");
// --src runs the CLI from source (used by the bun test wrapper); the default is the compiled binary.
const CMD = argv.includes("--src") ? [process.execPath, join(ROOT, "src", "cli", "main.ts")] : [process.env.TASTE_BIN || join(ROOT, "dist", "taste")];
if (!existsSync(CMD[CMD.length - 1]!)) {
  console.error(`seed-test: ${CMD[CMD.length - 1]} not found, run scripts/build.sh first`);
  process.exit(2);
}
const spec = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "seed-queries.json"), "utf8"));

const base = process.env.LW_SANDBOX_ROOT || tmpdir();
mkdirSync(base, { recursive: true });
const sbx = against ? "" : mkdtempSync(join(base, `lw-seed-${mode}-`));
const libDir = against ? resolve(against) : join(sbx, "lib");
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && (against || !k.startsWith("TASTE_"))) env[k] = v;
if (against) env.TASTE_HOME = libDir;
else Object.assign(env, { TASTE_HOME: libDir, TASTE_STATE: join(sbx, "state"), TASTE_CACHE: join(sbx, "cache"), TASTE_LOGS: join(sbx, "logs") });
const vision = process.env.TASTE_VISION || join(ROOT, "dist", "lightwell-vision");
if (existsSync(vision)) env.TASTE_VISION = vision;
if (!against) for (const d of ["lib", "state", "cache", "logs"]) mkdirSync(join(sbx, d), { recursive: true });

const fails: string[] = [];
const warns: string[] = [];
const fail = (m: string) => fails.push(m);
const warn = (m: string) => warns.push(m);

function taste(args: string[]): { code: number; out: string; err: string } {
  const p = Bun.spawnSync([...CMD, ...args], { env, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}
const json = <T = any>(args: string[]): T => {
  const r = taste([...args, "--json"]);
  if (!r.out.trim()) throw new Error(`taste ${args.join(" ")} printed nothing (exit ${r.code}): ${r.err}`);
  return JSON.parse(r.out) as T;
};

function hashTree(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.set(p, new Bun.CryptoHasher("sha256").update(readFileSync(p)).digest("hex"));
    }
  };
  walk(dir);
  return out;
}

type ImportJson = { imported: number; skipped: number; errors: number; items: Array<{ file: string; status: string; uid?: string }> };
const before = against ? new Map<string, string>() : hashTree(SEED);
console.log(against ? `checking ${libDir}` : `seed folder ${SEED}: ${before.size} files hashed, sandbox ${sbx}`);

const importArgs = ["import", SEED, "--from", "folder"];
if (mode === "notes") importArgs.push("--note-map", join(ROOT, "seeds", "design-inspirations.notes.json"));
const imp = against ? (JSON.parse(readFileSync(reportFile!, "utf8")) as ImportJson) : json<ImportJson>(importArgs);
console.log(`import: imported=${imp.imported} skipped=${imp.skipped} errors=${imp.errors}`);
if (imp.imported !== spec.import.imported) fail(`imported=${imp.imported}, expected ${spec.import.imported}`);
if (imp.skipped !== spec.import.skipped) fail(`skipped=${imp.skipped}, expected ${spec.import.skipped}`);
const nameOf = new Map<string, string>();
for (const it of imp.items) if (it.uid) nameOf.set(it.uid, basename(it.file));

if (!against) {
  const t0 = performance.now();
  const drained = json<{ processed: number; fixed: number; developing: number; failed: number; errors: unknown[]; net: { total: number } }>(["enrich", "--drain"]);
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(`enrich --drain: processed=${drained.processed} fixed=${drained.fixed} developing=${drained.developing} failed=${drained.failed} net_calls=${drained.net.total} in ${secs}s`);
}

const frames = json<{ items: any[] }>(["list", "--limit", "100"]).items;
const undone = frames.filter((f) => f.enrich?.done !== true);
if (frames.length !== spec.import.imported) fail(`${frames.length} frames listed, expected ${spec.import.imported}`);
if (undone.length) fail(`${undone.length} frames not done: ${undone.map((f) => nameOf.get(f.uid) ?? f.id).join(", ")}`);
const byName = new Map(frames.map((f) => [nameOf.get(f.uid) ?? f.id, f]));
for (const a of spec.import.avif as string[]) {
  const f = byName.get(a);
  const thumb = f?.assets?.thumb ? join(libDir, f.assets.thumb) : "";
  if (!thumb || !existsSync(thumb) || statSync(thumb).size === 0) fail(`no thumb.jpg for ${a}`);
}
const video = byName.get(spec.import.video);
if (!video || (video.assets?.extra?.length ?? 0) < 1) fail(`${spec.import.video} has no keyframe`);
else console.log(`video keyframes: ${video.assets.extra.length}`);

const rankOf = (results: Array<{ uid: string }>, names: string[]): number => {
  const i = results.findIndex((r) => names.includes(nameOf.get(r.uid) ?? ""));
  return i === -1 ? -1 : i + 1;
};
function table(id: string, q: string, results: Array<{ uid: string; title: string; score: number; why: string }>, names: string[]): number {
  const rank = rankOf(results, names);
  console.log(`\n${id} "${q}" expect ${names.join(" | ")} -> rank ${rank === -1 ? "none" : rank}`);
  results.slice(0, 8).forEach((r, i) => {
    const mark = names.includes(nameOf.get(r.uid) ?? "") ? "*" : " ";
    console.log(`  ${mark}${String(i + 1).padStart(2)} ${r.score.toFixed(3)} ${(nameOf.get(r.uid) ?? r.title).padEnd(40)} ${r.why}`);
  });
  return rank;
}

const search = (q: string) => json<{ results: Array<{ uid: string; title: string; score: number; why: string }> }>(["search", q, "--limit", "60"]).results;
const tol = spec.tolerance[mode];
const ranks: Record<string, number> = {};
for (const q of spec.queries as Array<{ id: string; q: string; expect: string[] }>) ranks[q.id] = table(q.id, q.q, search(q.q), q.expect);

for (const q of spec.queries as Array<{ id: string }>) {
  const r = ranks[q.id]!;
  if (mode === "notes") {
    if (r === -1 || r > tol.top) fail(`${q.id} rank ${r === -1 ? "none" : r}, needs top ${tol.top}`);
    else if (r > tol.warnTop) warn(`${q.id} rank ${r}, outside top ${tol.warnTop}`);
  } else if (q.id !== "Q3") {
    if (r === -1 || r > tol.top) fail(`${q.id} rank ${r === -1 ? "none" : r}, needs top ${tol.top}`);
  } else if (r === -1 || r > tol.q3Informational) {
    console.log(`Q3 is informational in bare mode: rank ${r === -1 ? "none" : r} (tolerance top ${tol.q3Informational})`);
  }
}

console.log("\nOCR set");
let ocrHits = 0;
for (const o of spec.ocr as Array<{ q: string; expect: string }>) {
  const r = rankOf(search(o.q), [o.expect]);
  const ok = r !== -1 && r <= (mode === "bare" ? tol.ocrTop : 3);
  if (ok) ocrHits++;
  console.log(`  ${ok ? "ok  " : "miss"} "${o.q}" -> ${o.expect} rank ${r === -1 ? "none" : r}`);
}
if (mode === "bare" && ocrHits < tol.ocrMin) fail(`OCR set ${ocrHits} of ${spec.ocr.length} in top ${tol.ocrTop}, needs ${tol.ocrMin}`);
if (mode === "notes" && ocrHits < spec.ocr.length) warn(`OCR set ${ocrHits} of ${spec.ocr.length} in top 3`);

if (mode === "notes") {
  taste(["reindex"]);
  const patch = join(libDir, "PATCH.md");
  if (!existsSync(patch)) warn("PATCH.md was not written (patch generation lands with M2-T10), avoid line not checked");
  else {
    const avoid = readFileSync(patch, "utf8").split("\n").find((l) => l.startsWith("avoid:")) ?? "";
    if (!/anchor/i.test(avoid)) fail(`PATCH.md avoid line does not name an Anchor frame: "${avoid}"`);
    else console.log(`PATCH.md ${avoid}`);
  }
}

if (!against) {
  const after = hashTree(SEED);
  let changed = 0;
  for (const [p, h] of before) if (after.get(p) !== h) changed++;
  if (changed || after.size !== before.size) fail(`source folder changed: ${changed} files differ, ${after.size - before.size} added`);
  else console.log(`\nsource hashes unchanged (${before.size} files)`);
}

for (const w of warns) console.log(`WARN ${w}`);
for (const f of fails) console.log(`FAIL ${f}`);
if (against) console.log(`checked ${libDir}`);
else if (!keep) rmSync(sbx, { recursive: true, force: true });
else console.log(`sandbox kept at ${sbx}`);
console.log(`SEED ${mode} ${fails.length ? "FAIL" : "PASS"}`);
process.exit(fails.length ? 1 : 0);
