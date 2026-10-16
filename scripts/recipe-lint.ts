// Lints the iOS Shortcut recipe: bun scripts/recipe-lint.ts integrations/ios/README.md
// Prints `recipe PASS inputs=<the five share sheet types> actions=<n>` or one `recipe FAIL <reason>` line per problem (exit 1).
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { SIDECAR_KEYS, TEXT_SUFFIX, parseTextShare } from "../src/core/phone.ts";

const REQUIRED_INPUTS = ["URLs", "Text", "Images", "Media", "Safari web pages"];
const problems: string[] = [];
const fail = (m: string) => problems.push(m);

const file = process.argv[2];
if (!file) {
  console.log("recipe FAIL usage: bun scripts/recipe-lint.ts <README.md>");
  process.exit(2);
}
const path = resolve(file);
let md: string;
try {
  md = readFileSync(path, "utf8");
} catch (e) {
  console.log(`recipe FAIL cannot read ${file}: ${(e as Error).message}`);
  process.exit(2);
}

if (new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`).test(md)) fail("the recipe contains an en or em dash");

const actions: string[] = [];
let expected = 1;
let inRecipe = false;
for (const line of md.split("\n")) {
  if (/^##\s+Recipe\s*$/.test(line)) inRecipe = true;
  else if (/^##\s+/.test(line)) inRecipe = false;
  if (!inRecipe) continue;
  const m = /^(\d+)\.\s+(.*)$/.exec(line);
  if (!m) continue;
  if (Number(m[1]) !== expected) fail(`action ${m[1]} is out of order (expected ${expected})`);
  expected = Number(m[1]) + 1;
  actions.push(m[2]!);
}
if (actions.length === 0) fail("no numbered actions under '## Recipe'");

let inputs: string[] = [];
const first = /^Receive (.+?) input from Share Sheet/.exec(actions[0] ?? "");
if (!first) fail("action 1 must read 'Receive ... input from Share Sheet'");
else {
  inputs = first[1]!.split(",").map((s) => s.trim());
  for (const want of REQUIRED_INPUTS) if (!inputs.includes(want)) fail(`action 1 does not receive '${want}'`);
  for (const got of inputs) if (!REQUIRED_INPUTS.includes(got)) fail(`action 1 receives an unexpected input '${got}'`);
}

const MAX_ACTIONS = 10;
if (actions.length > MAX_ACTIONS) fail(`the recipe has ${actions.length} actions; keep it to ${MAX_ACTIONS} or fewer`);

const count = (re: RegExp) => actions.filter((a) => re.test(a)).length;
if (!(count(/^If\b/) === 1 && count(/^Otherwise\b/) === 1 && count(/^End If\b/) === 1)) fail("expected exactly one If, one Otherwise and one End If");
const order = actions.map((a) => (/^If\b/.test(a) ? "if" : /^Otherwise\b/.test(a) ? "else" : /^End If\b/.test(a) ? "end" : "")).filter(Boolean).join(",");
if (order !== "if,else,end") fail("If, Otherwise and End If are out of order");

if (!actions.some((a) => /^Format Date\b/.test(a) && a.includes("`yyyyMMdd-HHmmss`"))) fail("no Format Date action with `yyyyMMdd-HHmmss`");
if (!actions.some((a) => /^Text\b/.test(a))) fail("no Text action for links and text");

const saves = actions.filter((a) => /^Save File\b/.test(a));
if (saves.length !== 2) fail("expected two Save File actions (the media file and the .lightwell.txt file)");
for (const s of saves) {
  if (!s.includes("Lightwell Inbox")) fail(`a Save File action does not name the folder 'Lightwell Inbox': ${s.slice(0, 60)}`);
  if (!/Ask Where to Save: off/.test(s)) fail(`a Save File action does not turn Ask Where to Save off: ${s.slice(0, 60)}`);
}
if (!actions.some((a) => /^(Text|Set Name)\b/.test(a) && a.includes(`\`lw-Stamp${TEXT_SUFFIX}\``))) fail(`no action names the text file \`lw-Stamp${TEXT_SUFFIX}\``);
if (!/Lightwell Inbox/.test(md)) fail("the recipe never names the 'Lightwell Inbox' folder");

for (const [i, m] of [...md.matchAll(/```txt\n([\s\S]*?)```/g)].entries()) if (!parseTextShare(m[1]!)) fail(`text example ${i + 1} is empty`);
if (!/```txt\n/.test(md)) fail("the recipe shows no .lightwell.txt example");

interface Schema {
  type?: string;
  additionalProperties?: boolean;
  properties?: Record<string, { type?: string; pattern?: string; maxLength?: number; format?: string }>;
  anyOf?: Array<{ required?: string[] }>;
}
const schemaPath = join(dirname(path), "sidecar.schema.json");
let schema: Schema | null = null;
try {
  schema = JSON.parse(readFileSync(schemaPath, "utf8")) as Schema;
} catch (e) {
  fail(`cannot read sidecar.schema.json: ${(e as Error).message}`);
}

function validate(value: unknown, s: Schema): string[] {
  const out: string[] = [];
  if (typeof value !== "object" || value === null || Array.isArray(value)) return ["not an object"];
  const o = value as Record<string, unknown>;
  const props = s.properties ?? {};
  for (const [k, v] of Object.entries(o)) {
    const p = props[k];
    if (!p) {
      if (s.additionalProperties === false) out.push(`unknown key '${k}'`);
      continue;
    }
    if (p.type === "string" && typeof v !== "string") {
      out.push(`'${k}' must be a string`);
      continue;
    }
    if (typeof v !== "string") continue;
    if (p.maxLength !== undefined && v.length > p.maxLength) out.push(`'${k}' is longer than ${p.maxLength}`);
    if (p.pattern && !new RegExp(p.pattern).test(v)) out.push(`'${k}' does not match ${p.pattern}`);
    if (p.format === "date-time" && !(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v) && !Number.isNaN(Date.parse(v)))) out.push(`'${k}' is not an ISO 8601 date-time with an offset`);
  }
  if (s.anyOf && !s.anyOf.some((c) => (c.required ?? []).every((k) => k in o))) out.push(`needs one of: ${s.anyOf.map((c) => (c.required ?? []).join("+")).join(", ")}`);
  return out;
}

if (schema) {
  const keys = Object.keys(schema.properties ?? {});
  if (keys.slice().sort().join() !== [...SIDECAR_KEYS].sort().join()) fail(`sidecar.schema.json keys (${keys.join(",")}) differ from the keys the daemon reads (${SIDECAR_KEYS.join(",")})`);
  const blocks = [...md.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]!);
  if (blocks.length === 0) fail("the recipe shows no JSON sidecar example");
  blocks.forEach((b, i) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(b);
    } catch (e) {
      fail(`example ${i + 1} is not valid JSON: ${(e as Error).message}`);
      return;
    }
    for (const p of validate(parsed, schema!)) fail(`example ${i + 1}: ${p}`);
  });
}

if (problems.length) {
  for (const p of problems) console.log(`recipe FAIL ${p}`);
  process.exit(1);
}
console.log(`recipe PASS inputs=${inputs.join(",")} actions=${actions.length}`);
