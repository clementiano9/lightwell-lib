import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { audit, buildMap, filePasses, parseJunit, scanTags, type DrMap } from "../../scripts/dr-audit.ts";
import { ROOT, sandbox, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

describe("dr-map.json", () => {
  const prd = readFileSync(join(ROOT, "PRD.md"), "utf8");
  const committed = JSON.parse(readFileSync(join(ROOT, "scripts", "dr-map.json"), "utf8")) as DrMap;

  test("is exactly what PRD Section 4 says", () => {
    expect(committed).toEqual(buildMap(prd));
  });

  test("covers DR-01 to DR-35, T-05 and the seed library", () => {
    for (let i = 1; i <= 35; i++) expect(committed.items[`DR-${String(i).padStart(2, "0")}`]).toBeDefined();
    expect(committed.items["T-05"]).toBeDefined();
    expect(committed.items["F-37"]).toBeDefined();
  });

  test("an item is due at the earliest milestone of its features", () => {
    expect(committed.items["DR-07"]).toMatchObject({ due: "M0", moscow: "Must", f: ["F-01", "F-07"] });
    expect(committed.items["DR-04"]).toMatchObject({ due: "M7", moscow: "Should" });
    expect(committed.items["DR-35"]!.milestones.length).toBe(8);
  });

  test("lists the PRD 4.1 deviations", () => {
    expect(committed.deviated).toEqual(["DR-01", "DR-04", "DR-05", "DR-08", "DR-11", "DR-12", "DR-13"]);
  });
});

describe("audit", () => {
  const map: DrMap = {
    version: 1,
    deviated: ["DR-02"],
    items: {
      "DR-01": { f: ["F-01"], milestones: ["M0"], due: "M0", moscow: "Must" },
      "DR-02": { f: ["F-02"], milestones: ["M0"], due: "M0", moscow: "Should" },
      "DR-03": { f: ["F-03"], milestones: ["M2"], due: "M2", moscow: "Must" },
    },
  };

  test("a tagged passing test covers; an untagged due Must fails; later items wait", () => {
    const tags = new Map([["DR-01", ["tests/unit/a.test.ts"]]]);
    const r = audit(map, tags, () => true, "M0");
    expect(r.rows.map((x) => [x.id, x.status])).toEqual([["DR-01", "covered"], ["DR-02", "missing"], ["DR-03", "later"]]);
    expect(r.missing).toBe(1);
    expect(r.mustMissing).toBe(0);
    expect(r.deviated).toBe(1);
    const strict = audit(map, new Map(), () => true, "M0");
    expect(strict.mustMissing).toBe(1);
    expect(audit(map, new Map(), () => true, "M2").mustMissing).toBe(2);
  });

  test("a tag in a failing file does not count", () => {
    const tags = new Map([["DR-01", ["tests/unit/a.test.ts"]]]);
    expect(audit(map, tags, () => false, "M0").rows[0]!.status).toBe("missing");
  });

  test("tags are read from test files and gate scripts", () => {
    mkdirSync(join(sb.root, "tests", "unit"), { recursive: true });
    mkdirSync(join(sb.root, "scripts"), { recursive: true });
    writeFileSync(join(sb.root, "tests", "unit", "a.test.ts"), "// @dr DR-01, DR-02, T-05\nimport x from 'y';\n");
    writeFileSync(join(sb.root, "scripts", "gate-a.sh"), "# @dr DR-03\n");
    writeFileSync(join(sb.root, "scripts", "other.sh"), "# @dr DR-09\n");
    writeFileSync(join(sb.root, "tests", "unit", "b.test.ts"), 'const s = "// @dr DR-09";\n');
    const tags = scanTags(sb.root);
    expect([...tags.keys()].sort()).toEqual(["DR-01", "DR-02", "DR-03", "T-05"]);
    expect(tags.get("DR-03")).toEqual(["scripts/gate-a.sh"]);
  });

  test("JUnit results give a pass flag per file", () => {
    const xml = `<testsuites><testsuite name="tests/a.test.ts" file="tests/a.test.ts" tests="3" assertions="9" failures="0" skipped="0" time="0">
      <testsuite name="inner" file="tests/a.test.ts" tests="3" assertions="9" failures="1" skipped="0" time="0"></testsuite></testsuite>
      <testsuite name="tests/b.test.ts" file="tests/b.test.ts" tests="2" assertions="4" failures="1" skipped="0" time="0"></testsuite>
      <testsuite name="tests/c.test.ts" file="tests/c.test.ts" tests="1" assertions="0" failures="0" skipped="1" time="0"></testsuite></testsuites>`;
    expect([...parseJunit(xml)]).toEqual([["tests/a.test.ts", true], ["tests/b.test.ts", false], ["tests/c.test.ts", false]]);
  });

  test("a node --test file counts only when node ran it and it passed; other files keep the bun and gate-script rules", () => {
    const bun = new Map([["tests/a.test.ts", true], ["tests/b.test.ts", false]]);
    const ran: string[] = [];
    const node = (f: string) => (ran.push(f), f === "tests/ui/ok.test.mjs");
    expect(filePasses("tests/ui/ok.test.mjs", bun, node)).toBe(true);
    expect(filePasses("tests/ui/bad.test.mjs", bun, node)).toBe(false);
    expect(filePasses("tests/a.test.ts", bun, node)).toBe(true);
    expect(filePasses("tests/b.test.ts", bun, node)).toBe(false);
    expect(filePasses("tests/never-ran.test.ts", bun, node)).toBe(false);
    expect(filePasses("scripts/gate-a.sh", bun, node)).toBe(true);
    expect(ran).toEqual(["tests/ui/ok.test.mjs", "tests/ui/bad.test.mjs"]);
  });

  test("node files are only run for a requirement that no bun test or script already covers", () => {
    const map = { version: 1 as const, items: { "DR-90": { f: ["F-1"], milestones: ["M0"], due: "M0", moscow: "Must" }, "DR-91": { f: ["F-2"], milestones: ["M0"], due: "M0", moscow: "Must" } }, deviated: [] };
    const tags = new Map([["DR-90", ["tests/ui/slow.test.mjs", "tests/a.test.ts"]], ["DR-91", ["tests/ui/slow.test.mjs"]]]);
    const ran: string[] = [];
    const bun = new Map([["tests/a.test.ts", true]]);
    const passing = (f: string) => filePasses(f, bun, (file) => (ran.push(file), false));
    const r = audit(map, tags, passing, "M0");
    expect(r.rows.find((x) => x.id === "DR-90")).toMatchObject({ status: "covered", files: ["tests/a.test.ts"] });
    expect(r.rows.find((x) => x.id === "DR-91")).toMatchObject({ status: "missing", files: [] });
    expect(ran).toEqual(["tests/ui/slow.test.mjs"]);
  });
});
