// @dr DR-30
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { recordDecision } from "../../src/core/decision.ts";
import { readSheet } from "../../src/core/sheets.ts";
import { readEvents } from "../../src/events.ts";
import { pathsOf } from "../daemon-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const design = (text: string) => JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: text, session_id: "t1", cwd: "/tmp" });

function library(): void {
  const paths = pathsOf(sb);
  seedFrame(paths, { title: "Warm landing hero A", fm: { mood: ["warm", "soft"], palette: ["#f2d9b8", "#d9a066"] }, thumb: true });
  seedFrame(paths, { title: "Warm landing hero B", fm: { mood: ["dusk", "warm"], palette: ["#2a1f2e", "#d9a066"] } });
  seedFrame(paths, { title: "Warm landing hero C", fm: { mood: ["grainy", "warm"], palette: ["#2a1f2e"] } });
}

describe("taste why", () => {
  test("says so when nothing was handed to a harness yet", async () => {
    const r = await taste(sb, ["why"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("no sheets yet");
    expect((await taste(sb, ["why", "--json"])).json<unknown>()).toEqual({ sheet: null });
  });

  test("shows the sheet the last hook injected: stamp first, then a score line per frame", async () => {
    library();
    const hook = (await taste(sb, ["hook", "claude-prompt"], { stdin: design("design a warm landing hero") })).json<any>();
    const r = await taste(sb, ["why"]);
    expect(r.code).toBe(0);
    const lines = r.stdout.split("\n");
    expect(lines[0]).toBe("Lightwell: 3 references, run `taste why`");
    expect(r.stdout.startsWith(hook.hookSpecificOutput.additionalContext)).toBe(true);
    const scored = lines.filter((l) => /^\d\. .*score \d\.\d{3}  why: /.test(l));
    expect(scored).toHaveLength(3);
  });

  test("--json equals the saved sheet: harness, frames, scores, text", async () => {
    library();
    await taste(sb, ["hook", "claude-prompt"], { stdin: design("design a warm landing hero") });
    const w = (await taste(sb, ["why", "--json"])).json<any>();
    expect(w.harness).toBe("claude-code");
    expect(w.event).toBe("UserPromptSubmit");
    expect(w.frames).toHaveLength(3);
    expect(w.stamp).toBe("Lightwell: 3 references, run `taste why`");
    const doc = readSheet(pathsOf(sb), w.sheet)!;
    expect(w.text).toBe(doc.text);
    expect(w.frames.map((f: any) => f.uid)).toEqual(doc.meta.frames);
    expect(w.frames.map((f: any) => f.score)).toEqual(doc.meta.scores);
    for (const f of w.frames) expect(f.path).toMatch(/\.md$/);
    expect(readdirSync(join(sb.home, "sheets", w.sheet.slice(2, 6) + "-" + w.sheet.slice(6, 8)))).toContain(`${w.sheet}.md`);
  });

  test("--sheet picks one, --last lists recent ones, a wrong id exits 3, both flags together exit 2", async () => {
    library();
    const first = (await taste(sb, ["digest", "--for", "warm landing hero", "--save", "--json"])).json<any>().sheet_id;
    await Bun.sleep(1100);
    await taste(sb, ["hook", "claude-prompt"], { stdin: design("design a warm landing hero") });
    const latest = (await taste(sb, ["why", "--json"])).json<any>();
    expect(latest.harness).toBe("claude-code");
    expect((await taste(sb, ["why", "--sheet", first, "--json"])).json<any>().harness).toBe("cli");
    const list = (await taste(sb, ["why", "--last", "5", "--json"])).json<{ items: Array<{ sheet: string }> }>().items;
    expect(list.map((s) => s.sheet)).toEqual([latest.sheet, first]);
    expect((await taste(sb, ["why", "--last", "2"])).stdout.split("\n").filter(Boolean)).toHaveLength(2);
    expect((await taste(sb, ["why", "--sheet", "s-20200101-000000-aaaa"])).code).toBe(3);
    expect((await taste(sb, ["why", "--sheet", "nope"])).code).toBe(3);
    expect((await taste(sb, ["why", "--sheet", first, "--last", "2"])).code).toBe(2);
    expect((await taste(sb, ["why", "--last", "0"])).code).toBe(2);
  });

  test("the newest of the last sheet and the last silent decision is what taste why shows", async () => {
    library();
    await taste(sb, ["hook", "claude-prompt"], { stdin: design("design a warm landing hero") });
    const sheet = (await taste(sb, ["why", "--json"])).json<any>().sheet as string;
    const decision = { harness: "codex", event: "UserPromptSubmit", fired: true, reason: "term", term: "landing page", prompt_head: "build the landing page for the sample flip engine", library_empty: false } as const;

    recordDecision(pathsOf(sb), decision, new Date(Date.now() - 3_600_000));
    expect((await taste(sb, ["why", "--json"])).json<any>().sheet).toBe(sheet);

    recordDecision(pathsOf(sb), decision, new Date(Date.now() + 5_000));
    const lines = (await taste(sb, ["why"])).stdout.split("\n");
    expect(lines[0]).toMatch(/^Last prompt  codex · \d{1,2} \w{3} \d\d:\d\d · "build the landing page for the sample flip engine"$/);
    expect(lines[1]).toBe('Fired on     "landing page" (design work)');
    expect(lines[2]).toBe("Nothing handed over: no saved frame was close enough to this task.");
    expect((await taste(sb, ["why", "--sheet", sheet, "--json"])).json<any>().sheet).toBe(sheet);
    expect((await taste(sb, ["why", "--last", "3", "--json"])).json<any>().items).toHaveLength(1);
  });

  test("a session card is explained too, and running why is counted as an event", async () => {
    library();
    const ui = join(sb.root, "site");
    Bun.spawnSync(["mkdir", "-p", ui]);
    await Bun.write(join(ui, "a.css"), "x");
    seedFrame(pathsOf(sb), { title: "Pinned thing", fm: { for: "site", mood: ["warm", "soft"], palette: ["#f2d9b8"], strips: ["quiet"] } });
    await Bun.write(join(sb.home, "strips", "quiet.md"), "---\nlightwell: 1\nslug: quiet\ntitle: quiet\npinned: true\norder: 0\nby: owner\ncreated_at: 2026-10-01T09:00:00+01:00\n---\nquiet\n");
    await taste(sb, ["hook", "claude-session"], { stdin: JSON.stringify({ hook_event_name: "SessionStart", source: "startup", session_id: "s", cwd: ui }) });
    const w = (await taste(sb, ["why", "--json"])).json<any>();
    expect(w.event).toBe("SessionStart");
    expect(w.frames.length).toBeGreaterThanOrEqual(1);
    expect(readEvents(pathsOf(sb)).filter((e) => e.e === "why_run")).toHaveLength(1);
  });
});
