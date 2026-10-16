// Feature-gap audit: which design requirements (DR) have a passing test tagged `@dr DR-xx`.
//   bun scripts/dr-audit.ts --through M0          runs `bun test`, reads the JUnit result
//   bun scripts/dr-audit.ts --through M2 --static trusts the tags without running anything
//   bun scripts/dr-audit.ts --write-map           rebuilds scripts/dr-map.json from PRD Section 4
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
export const MILESTONES = ["M0", "M1", "M2", "M3", "M4", "M5", "M6", "M7"] as const;
const MOSCOW_RANK: Record<string, number> = { Must: 3, Should: 2, Could: 1 };

export interface MapItem {
  f: string[];
  milestones: string[];
  due: string;
  moscow: string;
}
export interface DrMap {
  version: 1;
  items: Record<string, MapItem>;
  deviated: string[];
}

function idsIn(cell: string): string[] {
  const ids = cell.match(/DR-\d+|T-\d+/g) ?? [];
  return ids.length ? ids : /DECISIONS\.md/.test(cell) ? ["F-37"] : [];
}

function milestonesIn(cell: string): string[] {
  if (/\ball\b/i.test(cell)) return [...MILESTONES];
  return cell.match(/M\d/g) ?? [];
}

// Builds the map from the Section 4 feature table and the Section 4.1 deviation table of the PRD.
export function buildMap(prd: string): DrMap {
  const items: Record<string, { f: Set<string>; ms: Set<string>; moscow: string }> = {};
  const lines = prd.split("\n");
  for (const line of lines) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 8 || !/^F-\d+$/.test(cells[1] ?? "")) continue;
    const [, f, , drCell, , mCell, moscow] = cells as [string, string, string, string, string, string, string];
    for (const id of idsIn(drCell!)) {
      const it = (items[id] ??= { f: new Set(), ms: new Set(), moscow: "Could" });
      it.f.add(f);
      for (const m of milestonesIn(mCell)) it.ms.add(m);
      if ((MOSCOW_RANK[moscow] ?? 0) > (MOSCOW_RANK[it.moscow] ?? 0)) it.moscow = moscow;
    }
  }
  const out: Record<string, MapItem> = {};
  const key = (id: string) => (id.startsWith("DR-") ? 0 : id.startsWith("T-") ? 1 : 2) * 1000 + Number(id.replace(/\D/g, ""));
  for (const id of Object.keys(items).sort((a, b) => key(a) - key(b))) {
    const it = items[id]!;
    const ms = [...it.ms].sort();
    out[id] = { f: [...it.f].sort(), milestones: ms, due: ms[0] ?? "M7", moscow: it.moscow };
  }
  const deviated: string[] = [];
  let inSection = false;
  for (const line of lines) {
    if (/^### 4\.1/.test(line)) inSection = true;
    else if (inSection && /^#{1,3} /.test(line)) break;
    else if (inSection) {
      const m = /^\|\s*(DR-\d+)\s*\|/.exec(line);
      if (m) deviated.push(m[1]!);
    }
  }
  return { version: 1, items: out, deviated };
}

export type Status = "covered" | "missing" | "later";

export interface AuditRow {
  id: string;
  moscow: string;
  due: string;
  status: Status;
  deviated: boolean;
  files: string[];
}

export interface AuditResult {
  through: string;
  rows: AuditRow[];
  missing: number;
  mustMissing: number;
  covered: number;
  deviated: number;
  later: number;
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? (e.name === "fixtures" || e.name === "node_modules" ? [] : walk(p)) : [p];
  });
}

export function scanTags(root: string): Map<string, string[]> {
  const files = [
    ...walk(join(root, "tests")).filter((f) => /\.(test\.(ts|mjs)|sh)$/.test(f)),
    ...walk(join(root, "scripts")).filter((f) => /\/gate-[^/]+\.sh$/.test(f)),
  ];
  const byId = new Map<string, string[]>();
  for (const f of files) {
    const rel = relative(root, f);
    for (const line of readFileSync(f, "utf8").split("\n")) {
      const m = /^\s*(?:\/\/|#)\s*@dr\s+(.+)$/.exec(line);
      if (!m) continue;
      for (const id of m[1]!.match(/DR-\d+|T-\d+|F-\d+/g) ?? []) {
        const list = byId.get(id) ?? [];
        if (!list.includes(rel)) list.push(rel);
        byId.set(id, list);
      }
    }
  }
  return byId;
}

// File-level result from bun's JUnit reporter: a file passes when it ran tests and none failed.
export function parseJunit(xml: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const re = /<testsuite name="([^"]+)" file="([^"]+)" tests="(\d+)" assertions="\d+" failures="(\d+)" skipped="(\d+)"/g;
  for (const m of xml.matchAll(re)) {
    if (m[1] !== m[2]) continue;
    out.set(m[2]!, Number(m[4]) === 0 && Number(m[3]) - Number(m[5]) > 0);
  }
  return out;
}

const isNodeTest = (file: string): boolean => /\.mjs$/.test(file);

// Whether a tagged file counts as passing. A `.mjs` file is a node --test file: bun does not run it, so it only counts when node
// ran it and it passed. Gate scripts (`.sh`) are tagged but cannot be run here, so they count as tagged.
export function filePasses(file: string, bun: ReadonlyMap<string, boolean>, node: (file: string) => boolean): boolean {
  if (isNodeTest(file)) return node(file);
  return bun.has(file) ? bun.get(file)! : !/\.test\.ts$/.test(file);
}

// Runs one node --test file on its own; its exit code is the verdict. Without node nothing passes.
export function runNodeTest(file: string, root: string = ROOT): boolean {
  const r = Bun.spawnSync(["node", "--test", "--test-concurrency=1", file], { cwd: root, env: { ...process.env, LW_DR_AUDIT: "1" }, stdout: "ignore", stderr: "ignore" });
  return r.exitCode === 0;
}

export function audit(map: DrMap, tags: Map<string, string[]>, passing: ((file: string) => boolean) | null, through: string): AuditResult {
  const cut = MILESTONES.indexOf(through as (typeof MILESTONES)[number]);
  const rows: AuditRow[] = Object.entries(map.items).map(([id, it]) => {
    const tagged = tags.get(id) ?? [];
    // Node files are slow (a browser each): they are only run for a requirement nothing else already covers.
    let files = tagged.filter((f) => !passing || (!isNodeTest(f) && passing(f)));
    if (passing && !files.length) files = tagged.filter((f) => isNodeTest(f) && passing(f));
    const due = MILESTONES.indexOf(it.due as (typeof MILESTONES)[number]);
    const status: Status = files.length ? "covered" : due <= cut ? "missing" : "later";
    return { id, moscow: it.moscow, due: it.due, status, deviated: map.deviated.includes(id), files };
  });
  return {
    through,
    rows,
    missing: rows.filter((r) => r.status === "missing").length,
    mustMissing: rows.filter((r) => r.status === "missing" && r.moscow === "Must").length,
    covered: rows.filter((r) => r.status === "covered").length,
    deviated: rows.filter((r) => r.deviated).length,
    later: rows.filter((r) => r.status === "later").length,
  };
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const mapFile = join(ROOT, "scripts", "dr-map.json");
  if (argv.includes("--write-map")) {
    const map = buildMap(readFileSync(join(ROOT, "PRD.md"), "utf8"));
    writeFileSync(mapFile, JSON.stringify(map, null, 2) + "\n");
    console.log(`wrote ${relative(ROOT, mapFile)} with ${Object.keys(map.items).length} items`);
    return 0;
  }
  const i = argv.indexOf("--through");
  const through = i === -1 ? "M7" : argv[i + 1]!;
  if (!(MILESTONES as readonly string[]).includes(through)) {
    console.error("usage: bun scripts/dr-audit.ts --through M0..M7 [--static]");
    return 2;
  }
  const map = JSON.parse(readFileSync(mapFile, "utf8")) as DrMap;
  const tags = scanTags(ROOT);

  let passing: ((f: string) => boolean) | null = null;
  if (!argv.includes("--static") && !process.env.LW_DR_AUDIT) {
    const tmp = mkdtempSync(join(process.env.LW_SANDBOX_ROOT || tmpdir(), "lw-dr-audit-"));
    const xml = join(tmp, "junit.xml");
    mkdirSync(tmp, { recursive: true });
    Bun.spawnSync([process.execPath, "test", "--reporter=junit", `--reporter-outfile=${xml}`], {
      cwd: ROOT,
      env: { ...process.env, LW_DR_AUDIT: "1" },
      stdout: "ignore",
      stderr: "ignore",
    });
    const results = existsSync(xml) ? parseJunit(readFileSync(xml, "utf8")) : new Map<string, boolean>();
    rmSync(tmp, { recursive: true, force: true });
    const nodeResults = new Map<string, boolean>();
    passing = (f) => filePasses(f, results, (file) => nodeResults.get(file) ?? nodeResults.set(file, runNodeTest(file)).get(file)!);
  }

  const r = audit(map, tags, passing, through);
  for (const row of r.rows) {
    if (row.status === "later" && !row.files.length) continue;
    const mark = row.deviated ? " deviated" : "";
    console.log(`${row.id.padEnd(6)} ${row.moscow.padEnd(6)} due ${row.due} ${row.status}${mark}${row.files.length ? "  " + row.files.join(", ") : ""}`);
  }
  const pass = r.mustMissing === 0;
  console.log(`DR audit ${through}: missing=${r.missing} covered=${r.covered} deviated=${r.deviated} later=${r.later} ${pass ? "PASS" : "FAIL"}`);
  return pass ? 0 : 6;
}

if (import.meta.main) process.exit(await main());
