// Export library A, unpack it into library B with ditto, reindex B and compare the two.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const BIN = process.env.TASTE_BIN || join(ROOT, "dist", "taste");
if (!existsSync(BIN)) {
  console.error(`roundtrip: ${BIN} not found, run scripts/build.sh first`);
  process.exit(1);
}

const base = process.env.LW_SANDBOX_ROOT || tmpdir();
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, "lw-roundtrip-"));

function envFor(name: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("TASTE_")) env[k] = v;
  for (const d of ["lib", "state", "cache", "logs"]) mkdirSync(join(root, name, d), { recursive: true });
  return {
    ...env,
    TASTE_HOME: join(root, name, "lib"),
    TASTE_STATE: join(root, name, "state"),
    TASTE_CACHE: join(root, name, "cache"),
    TASTE_LOGS: join(root, name, "logs"),
  };
}

function taste(env: Record<string, string>, args: string[], stdin?: string): { code: number; out: string; err: string } {
  const p = Bun.spawnSync([BIN, ...args], { env, stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin), stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode ?? 1, out: p.stdout.toString(), err: p.stderr.toString() };
}

function must(env: Record<string, string>, args: string[], stdin?: string): string {
  const r = taste(env, args, stdin);
  if (r.code !== 0) fail(`taste ${args.join(" ")} exited ${r.code}: ${r.err.trim()}`);
  return r.out;
}

function fail(msg: string): never {
  console.error(`roundtrip FAIL: ${msg}`);
  rmSync(root, { recursive: true, force: true });
  process.exit(1);
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

const sha = (f: string) => new Bun.CryptoHasher("sha256").update(readFileSync(f)).digest("hex");

const A = envFor("a");
const B = envFor("b");

// Library A: every image fixture, text, a URL, then owner edits.
const images = join(ROOT, "tests", "fixtures", "images");
const uids: string[] = [];
for (const f of readdirSync(images).sort()) {
  const r = JSON.parse(must(A, ["add", join(images, f), "--json"]));
  if (!r.duplicate) uids.push(r.uid);
}
uids.push(JSON.parse(must(A, ["add", "--text", "Volcán de Fuego: “quotes” & |pipes| 🌋\nsecond line", "--title", "Volcán: a \"title\" with | pipe", "--json"])).uid);
uids.push(JSON.parse(must(A, ["add", "-", "--json"], "warm dusk menu idea")).uid);
uids.push(JSON.parse(must(A, ["add", "https://example.com/work/dusk-poster", "--json"])).uid);
must(A, ["note", uids[0]!, "grain, dusk light: soft & warm"]);
must(A, ["note", uids[1]!, "second note #hash"]);
must(A, ["tag", uids[0]!, "+card", "+dusty rose"]);
must(A, ["tag", uids[2]!, "+wordmark"]);
must(A, ["strip", uids[0]!, "+Dusk and Grain"]);
must(A, ["strip", uids[1]!, "+Dusk and Grain", "+quiet"]);
must(A, ["pin", "dusk-and-grain"]);
must(A, ["feedback", uids[0]!, "used"]);
must(A, ["reindex"]);

const zip = join(root, "export.zip");
must(A, ["export", "--out", zip]);
if (!existsSync(zip)) fail("export wrote no zip");

mkdirSync(B.TASTE_HOME!, { recursive: true });
const ditto = Bun.spawnSync(["ditto", "-x", "-k", zip, B.TASTE_HOME!], { stderr: "pipe" });
if (ditto.exitCode !== 0) fail(`ditto -x failed: ${ditto.stderr.toString()}`);
must(B, ["reindex"]);

const pick = (items: any[]) =>
  items
    .map((i) => ({ uid: i.uid, title: i.title, tags: i.tags ?? [], palette: i.palette ?? [], note: i.note ?? null, strips: i.strips ?? [], type: i.type, captured_at: i.captured_at }))
    .sort((a, b) => (a.uid < b.uid ? -1 : 1));
const listA = pick(JSON.parse(must(A, ["list", "--json", "--limit", "100000"])).items);
const listB = pick(JSON.parse(must(B, ["list", "--json", "--limit", "100000"])).items);

let diff = 0;
if (listA.length !== listB.length) {
  diff++;
  console.error(`frame count differs: ${listA.length} vs ${listB.length}`);
}
for (const a of listA) {
  const b = listB.find((x) => x.uid === a.uid);
  if (!b) {
    diff++;
    console.error(`missing in B: ${a.uid}`);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) {
    diff++;
    console.error(`differs: ${a.uid}\n  A ${JSON.stringify(a)}\n  B ${JSON.stringify(b)}`);
  }
}

const libA = A.TASTE_HOME!;
const libB = B.TASTE_HOME!;
for (const f of walk(join(libA, "assets"))) {
  const rel = relative(libA, f);
  const g = join(libB, rel);
  if (!existsSync(g)) {
    diff++;
    console.error(`asset missing in B: ${rel}`);
  } else if (sha(f) !== sha(g)) {
    diff++;
    console.error(`asset differs: ${rel}`);
  }
}
for (const f of [...walk(join(libA, "frames")), ...walk(join(libA, "strips"))]) {
  const rel = relative(libA, f);
  if (!existsSync(join(libB, rel)) || sha(f) !== sha(join(libB, rel))) {
    diff++;
    console.error(`file differs: ${rel}`);
  }
}

const manifest = JSON.parse(readFileSync(join(libB, "manifest.json"), "utf8"));
for (const e of manifest.entries as Array<{ path: string; sha256: string }>) {
  const g = join(libB, e.path);
  if (!existsSync(g) || sha(g) !== e.sha256) {
    diff++;
    console.error(`manifest entry does not match: ${e.path}`);
  }
}

rmSync(root, { recursive: true, force: true });
if (diff > 0) {
  console.log(`roundtrip FAIL frames=${listA.length} diff=${diff}`);
  process.exit(1);
}
console.log(`roundtrip PASS frames=${listA.length} diff=0`);
