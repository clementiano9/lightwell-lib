// Checks a SKILL.md against the rules Claude Code applies to skills.
//   bun scripts/skill-lint.ts <path to SKILL.md>
// -> name=lightwell desc_chars=492 PASS
import { readFileSync } from "node:fs";
import { parseDoc } from "../src/core/frontmatter.ts";

const file = process.argv[2];
if (!file) {
  console.error("usage: bun scripts/skill-lint.ts <SKILL.md>");
  process.exit(2);
}

const problems: string[] = [];
let name = "";
let desc = "";
try {
  const text = readFileSync(file, "utf8");
  const { data, body } = parseDoc(text);
  name = typeof data.name === "string" ? data.name : "";
  desc = typeof data.description === "string" ? data.description : "";
  if (!/^[a-z0-9-]{1,64}$/.test(name)) problems.push("name must match ^[a-z0-9-]{1,64}$");
  if (/anthropic|claude/.test(name)) problems.push("name must not contain a reserved word");
  if (desc.trim() === "") problems.push("description is empty");
  if (desc.length >= 1536) problems.push(`description is ${desc.length} characters, limit is 1,535`);
  if (/<[a-z][^>]*>/i.test(desc)) problems.push("description must not contain XML tags");
  if (body.trim() === "") problems.push("the skill has no instructions");
  if (text.split("\n").length > 500) problems.push("more than 500 lines");
  for (const k of Object.keys(data)) if (!["name", "description", "allowed-tools", "when_to_use", "model", "argument-hint", "disable-model-invocation"].includes(k)) problems.push(`unknown frontmatter key '${k}'`);
} catch (e) {
  problems.push((e as Error).message);
}

if (problems.length) {
  for (const p of problems) console.error(`skill-lint: ${p}`);
  console.log(`name=${name} desc_chars=${desc.length} FAIL`);
  process.exit(1);
}
console.log(`name=${name} desc_chars=${desc.length} PASS`);
