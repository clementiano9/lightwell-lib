// @dr DR-27, DR-28, DR-31
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cursorSession } from "../../src/hooks/cursor.ts";
import { readDecision } from "../../src/core/decision.ts";
import { readSheet } from "../../src/core/sheets.ts";
import { readEvents } from "../../src/events.ts";
import { pathsOf } from "../daemon-helpers.ts";
import { ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const STAMP = /^Lightwell: \d+ references?, run `taste why`$/;
const hook = (name: string, stdin: string, env: Record<string, string> = {}) => taste(sb, ["hook", name], { stdin, env });
const prompt = (text: string, extra: Record<string, unknown> = {}) => JSON.stringify({ prompt: text, session_id: "s1", cwd: "/tmp", ...extra });

function warmFrames(): void {
  const paths = pathsOf(sb);
  seedFrame(paths, { title: "Warm landing hero A", fm: { mood: ["warm", "soft"], palette: ["#f2d9b8", "#d9a066"] }, thumb: true });
  seedFrame(paths, { title: "Warm landing hero B", fm: { mood: ["dusk", "warm"], palette: ["#2a1f2e", "#d9a066"] } });
  seedFrame(paths, { title: "Warm landing hero C", fm: { mood: ["grainy", "warm"], palette: ["#2a1f2e"] } });
}

function demoLibrary(n = 30): void {
  const r = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "make-demo-library.ts"), "--n", String(n)], { env: sb.env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
}

function uiFolder(name = "ui"): string {
  const dir = join(sb.root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "app.css"), "body{}");
  return dir;
}

describe("codex-prompt and codex-session (same JSON as Claude Code)", () => {
  test("a design prompt prints the stamp and the sheet, saved for the codex harness", async () => {
    warmFrames();
    const r = await hook("codex-prompt", prompt("design a warm landing hero for the beat tape", { hook_event_name: "UserPromptSubmit", turn_id: "t1", model: "gpt-5", transcript_path: null }));
    expect(r.code).toBe(0);
    const out = r.json<any>();
    expect(Object.keys(out).sort()).toEqual(["hookSpecificOutput", "systemMessage"]);
    expect(out.systemMessage).toMatch(STAMP);
    expect(out.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
    expect(out.hookSpecificOutput.additionalContext.split("\n")[0]).toBe(out.systemMessage);
    expect(out.hookSpecificOutput.additionalContext.length).toBeLessThan(8000);
    const id = /^Sheet (s-\d{8}-\d{6}-[a-z2-7]{4})/m.exec(out.hookSpecificOutput.additionalContext)![1]!;
    expect(readSheet(pathsOf(sb), id)!.meta).toMatchObject({ harness: "codex", event: "UserPromptSubmit", session: "s1" });
    expect(readEvents(pathsOf(sb)).some((e) => e.e === "digest" && e.harness === "codex" && e.injected === true)).toBe(true);
  });

  test("a prompt that is not about design, bad input and a missing state folder print nothing and exit 0", async () => {
    warmFrames();
    for (const stdin of [prompt("fix the failing sql migration"), "not json", "", "[]", '{"prompt":7}']) {
      const r = await hook("codex-prompt", stdin);
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    }
    expect((await hook("codex-prompt", prompt("design a warm landing hero"), { TASTE_STATE: "/nonexistent/state" })).code).toBe(0);
  });

  test("a design prompt nothing is close to prints the stamp and the same record, for the codex harness", async () => {
    warmFrames();
    const out = (await hook("codex-prompt", prompt("design an underwater poster in deep ocean blue", { hook_event_name: "UserPromptSubmit" }))).json<any>();
    expect(out.systemMessage).toBe("Lightwell: no close references, run `taste why`");
    expect(out.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
    expect(readDecision(pathsOf(sb))).toMatchObject({ harness: "codex", event: "UserPromptSubmit", fired: true });
  });

  test("session card for a UI folder: SessionStart output without a systemMessage", async () => {
    demoLibrary();
    const dir = uiFolder();
    const out = (await hook("codex-session", JSON.stringify({ hook_event_name: "SessionStart", source: "startup", session_id: "s2", cwd: dir, model: "gpt-5", transcript_path: null }))).json<any>();
    expect(out.systemMessage).toBeUndefined();
    expect(out.hookSpecificOutput.hookEventName).toBe("SessionStart");
    expect(out.hookSpecificOutput.additionalContext.startsWith("Lightwell:")).toBe(true);
    const id = /^Sheet (s-\d{8}-\d{6}-[a-z2-7]{4})/m.exec(out.hookSpecificOutput.additionalContext)![1]!;
    expect(readSheet(pathsOf(sb), id)!.meta.harness).toBe("codex");
  });
});

describe("gemini-before-agent", () => {
  test("a design prompt prints systemMessage and hookSpecificOutput for BeforeAgent", async () => {
    warmFrames();
    const r = await hook("gemini-before-agent", prompt("design a warm landing hero for the beat tape", { hook_event_name: "BeforeAgent", timestamp: "2026-10-01T10:00:00Z", transcript_path: "/t" }));
    expect(r.code).toBe(0);
    const out = r.json<any>();
    expect(Object.keys(out).sort()).toEqual(["hookSpecificOutput", "systemMessage"]);
    expect(out.systemMessage).toMatch(STAMP);
    expect(out.hookSpecificOutput.hookEventName).toBe("BeforeAgent");
    const ctx: string = out.hookSpecificOutput.additionalContext;
    expect(ctx.split("\n")[0]).toBe(out.systemMessage);
    expect(ctx).toContain("Warm landing hero");
    const id = /^Sheet (s-\d{8}-\d{6}-[a-z2-7]{4})/m.exec(ctx)![1]!;
    expect(readSheet(pathsOf(sb), id)!.meta).toMatchObject({ harness: "gemini-cli", event: "BeforeAgent", session: "s1", cwd: "/tmp" });
  });

  test("silence for other prompts and bad input; exit code is always 0", async () => {
    for (const stdin of [prompt("fix the failing sql migration"), "nope", "{}"]) {
      const r = await hook("gemini-before-agent", stdin);
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    }
  });

  test("an empty library and a library with nothing close both say so, with the BeforeAgent event name", async () => {
    const empty = await hook("gemini-before-agent", prompt("design a warm landing hero"));
    expect(empty.code).toBe(0);
    expect(empty.json<any>()).toEqual({
      systemMessage: "Lightwell: library is empty, nothing to hand over",
      hookSpecificOutput: { hookEventName: "BeforeAgent", additionalContext: "Lightwell: library is empty, nothing to hand over" },
    });
    expect(readEvents(pathsOf(sb)).some((e) => e.e === "digest" && e.harness === "gemini-cli" && e.injected === false)).toBe(true);

    warmFrames();
    const far = (await hook("gemini-before-agent", prompt("design an underwater poster in deep ocean blue"))).json<any>();
    expect(far.systemMessage).toBe("Lightwell: no close references, run `taste why`");
    expect(far.hookSpecificOutput.hookEventName).toBe("BeforeAgent");
    expect(readDecision(pathsOf(sb))).toMatchObject({ harness: "gemini-cli", event: "BeforeAgent", fired: true });
  });
});

describe("cursor-session", () => {
  test("the plan's line: {cwd} in, additional_context starting with the stamp out", async () => {
    demoLibrary();
    const dir = uiFolder();
    const r = await hook("cursor-session", JSON.stringify({ cwd: dir }));
    expect(r.code).toBe(0);
    const out = r.json<any>();
    expect(Object.keys(out)).toEqual(["additional_context"]);
    expect(out.additional_context.startsWith("Lightwell:")).toBe(true);
    expect(out.additional_context.length).toBeLessThanOrEqual(1500);
    const id = /^Sheet (s-\d{8}-\d{6}-[a-z2-7]{4})/m.exec(out.additional_context)![1]!;
    expect(readSheet(pathsOf(sb), id)!.meta).toMatchObject({ harness: "cursor", event: "SessionStart" });
  });

  test("Cursor's own input has workspace_roots and no cwd", async () => {
    demoLibrary();
    const dir = uiFolder("site");
    const input = { session_id: "c1", is_background_agent: false, composer_mode: "agent", hook_event_name: "sessionStart", cursor_version: "2.0", workspace_roots: ["", dir, "/other"], user_email: null, transcript_path: null };
    const out = (await hook("cursor-session", JSON.stringify(input))).json<any>();
    expect(out.additional_context.startsWith("Lightwell:")).toBe(true);
  });

  test("a folder that is not UI work, no folder at all and bad input print nothing", async () => {
    demoLibrary(20);
    const plain = join(sb.root, "plain");
    mkdirSync(plain, { recursive: true });
    writeFileSync(join(plain, "notes.txt"), "x");
    for (const stdin of [JSON.stringify({ cwd: plain }), "{}", "nope", JSON.stringify({ workspace_roots: [] })]) {
      const r = await hook("cursor-session", stdin);
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    }
  });

  test("the handler maps a missing folder to null without touching the library", async () => {
    expect(await cursorSession(pathsOf(sb), {}, () => {})).toBeNull();
  });
});
