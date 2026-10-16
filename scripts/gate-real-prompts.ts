// Measures the design gate on the owner's real typed prompts (read only; no prompt text is stored anywhere).
//   bun scripts/gate-real-prompts.ts                       fire rate over all prompts, and what the second (sentence vector) stage adds
//   bun scripts/gate-real-prompts.ts --sample 60 --seed 3   prints "<id> <first 140 chars>" to stdout for labelling by hand
//   bun scripts/gate-real-prompts.ts --eval labels.json     recall and false positive rate against {"<id>": true|false}
// The id is the first 8 hex digits of the prompt's sha256, so labels can live outside the repo without the text.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { gate } from "../src/digest/gate.ts";
import { exemplarVectors, semanticGate } from "../src/digest/semantic.ts";
import { createEmbedServer } from "../src/search/embed-server.ts";

const argv = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? undefined : argv[i + 1];
};
const root = flag("root") ?? join(homedir(), ".claude", "projects");

function* jsonlFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* jsonlFiles(p);
    else if (name.endsWith(".jsonl")) yield p;
  }
}

// Messages that arrive in the user role but are written by the harness or by another session, not typed by the owner.
const INJECTED = /^(Caveat:|\[Request interrupted|Another Claude session sent|This session is being continued|\d+ background agents? )/;

// Text typed by the owner: no tool results, no sub-agent turns, no harness-injected blocks, interactive sessions only.
function typedPrompt(line: string): string | null {
  if (!line.includes('"type":"user"')) return null;
  let o: any;
  try {
    o = JSON.parse(line);
  } catch {
    return null;
  }
  if (o.type !== "user" || o.isSidechain || o.isMeta || o.toolUseResult != null || o.sourceToolAssistantUUID != null) return null;
  if (o.entrypoint !== "cli" || o.isCompactSummary || o.isVisibleInTranscriptOnly || (o.origin && o.origin.kind !== "human")) return null;
  const c = o.message?.content;
  const text = typeof c === "string" ? c : Array.isArray(c) ? c.filter((b: any) => b?.type === "text" && typeof b.text === "string").map((b: any) => b.text).join("\n") : "";
  const t = text.trim();
  if (!t || t.startsWith("<") || t.includes("<system-reminder>") || INJECTED.test(t)) return null;
  return t;
}

function collect(): Map<string, string> {
  const out = new Map<string, string>();
  if (!existsSync(root)) return out;
  for (const file of jsonlFiles(root)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const t = typedPrompt(line);
      if (!t) continue;
      const id = createHash("sha256").update(t).digest("hex").slice(0, 8);
      if (!out.has(id)) out.set(id, t);
    }
  }
  return out;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const prompts = collect();
if (prompts.size === 0) {
  console.log("fire_rate=n/a prompts=0 WARN (no prompt history found)");
  process.exit(0);
}

const sampleN = flag("sample");
if (sampleN !== undefined) {
  const rand = mulberry(Number(flag("seed") ?? 1));
  const ids = [...prompts.keys()].sort();
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  const head = Number(flag("head") ?? 140);
  for (const id of ids.slice(0, Number(sampleN))) console.log(`${id} ${prompts.get(id)!.replace(/\s+/g, " ").slice(0, head)}`);
  process.exit(0);
}

const evalFile = flag("eval");
if (evalFile !== undefined) {
  const labels = JSON.parse(readFileSync(evalFile, "utf8")) as Record<string, boolean>;
  let tp = 0;
  let fn = 0;
  let fp = 0;
  let tn = 0;
  for (const [id, design] of Object.entries(labels)) {
    const text = prompts.get(id);
    if (text === undefined) continue;
    const fires = gate(text).fires;
    if (design) fires ? tp++ : fn++;
    else fires ? fp++ : tn++;
  }
  const recall = tp + fn ? tp / (tp + fn) : NaN;
  const fpr = fp + tn ? fp / (fp + tn) : NaN;
  console.log(`real_sample n=${tp + fn + fp + tn} design=${tp + fn} other=${fp + tn} recall=${recall.toFixed(3)} fpr=${fpr.toFixed(3)}`);
  process.exit(0);
}

let fired = 0;
for (const text of prompts.values()) if (gate(text).fires) fired++;
const rate = fired / prompts.size;
const ok = rate >= 0.05 && rate <= 0.45;

// The second stage as the daemon runs it, over the prompts the keyword stage let through. Counts only; nothing is printed or stored.
let second = "second stage n/a (no vision helper)";
{
  const vision = process.env.TASTE_VISION ?? join(import.meta.dir, "..", "dist", "lightwell-vision");
  const server = createEmbedServer({ ...process.env, TASTE_VISION: vision });
  const db = new Database(":memory:");
  db.exec("CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT)");
  const embed = (t: string) => server.embed(t);
  if (existsSync(vision) && (await exemplarVectors(db, embed))) {
    let asked = 0;
    let extra = 0;
    for (const text of prompts.values()) {
      const g = gate(text);
      if (g.fires || g.reason !== "none") continue;
      const r = await semanticGate(db, text, embed);
      if (!r) continue;
      asked++;
      if (r.fires) extra++;
    }
    second = `second stage looked at ${asked} and added ${extra}, so ${((fired + extra) / prompts.size).toFixed(3)} with it`;
  }
  server.close();
}
console.log(`fire_rate=${rate.toFixed(3)} fired=${fired} prompts=${prompts.size} ${ok ? "PASS" : "WARN"} (0.05 <= x <= 0.45); ${second}`);
