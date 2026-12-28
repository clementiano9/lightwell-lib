// @dr DR-27, DR-28, DR-30
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { readDecision } from "../../src/core/decision.ts";
import { readSheet } from "../../src/core/sheets.ts";
import { readEvents } from "../../src/events.ts";
import { pathsOf, startDaemonProcess } from "../daemon-helpers.ts";
import { ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const STAMP = /^Lightwell: \d+ references?, run `taste why`$/;
const prompt = (text: string, extra: Record<string, unknown> = {}) => JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: text, session_id: "t1", cwd: "/tmp", ...extra });
const savedSheets = () => [...new Bun.Glob("sheets/**/*.md").scanSync(pathsOf(sb).library)];
const hook = (name: string, stdin: string, env: Record<string, string> = {}) => taste(sb, ["hook", name], { stdin, env });

function demoLibrary(n = 30): void {
  const r = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "make-demo-library.ts"), "--n", String(n)], { env: sb.env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
}

function warmFrames(): void {
  const paths = pathsOf(sb);
  seedFrame(paths, { title: "Warm landing hero A", fm: { mood: ["warm", "soft"], palette: ["#f2d9b8", "#d9a066"] }, thumb: true });
  seedFrame(paths, { title: "Warm landing hero B", fm: { mood: ["dusk", "warm"], palette: ["#2a1f2e", "#d9a066"] } });
  seedFrame(paths, { title: "Warm landing hero C", fm: { mood: ["grainy", "warm"], palette: ["#2a1f2e"] } });
}

describe("claude-prompt", () => {
  test("a design prompt prints the stamp for the owner and the whole sheet for the model", async () => {
    warmFrames();
    const r = await hook("claude-prompt", prompt("design a warm landing hero for the beat tape"));
    expect(r.code).toBe(0);
    const out = r.json<{ systemMessage: string; hookSpecificOutput: { hookEventName: string; additionalContext: string } }>();
    expect(Object.keys(out).sort()).toEqual(["hookSpecificOutput", "systemMessage"]);
    expect(out.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
    const ctx = out.hookSpecificOutput.additionalContext;
    expect(ctx.split("\n")[0]).toBe(out.systemMessage);
    expect(out.systemMessage).toBe("Lightwell: 3 references, run `taste why`");
    expect(ctx.length).toBeLessThan(8000);
    expect(ctx).toContain("Warm landing hero");
    expect(r.stdout.endsWith("\n")).toBe(true);
  });

  test("the sheet is saved for the harness and the digest is logged", async () => {
    warmFrames();
    const r = await hook("claude-prompt", prompt("design a warm landing hero", { session_id: "sess-9", cwd: "/work/beat-tape" }));
    const out = r.json<{ hookSpecificOutput: { additionalContext: string } }>();
    const id = /^Sheet (s-\d{8}-\d{6}-[a-z2-7]{4})/m.exec(out.hookSpecificOutput.additionalContext)![1]!;
    const doc = readSheet(pathsOf(sb), id)!;
    expect(doc.meta).toMatchObject({ harness: "claude-code", event: "UserPromptSubmit", session: "sess-9", cwd: "/work/beat-tape" });
    expect(doc.text).toBe(out.hookSpecificOutput.additionalContext);
    expect(readEvents(pathsOf(sb)).some((e) => e.e === "digest" && e.gated === true && e.injected === true && e.harness === "claude-code")).toBe(true);
  });

  test("a prompt that is not about design prints nothing", async () => {
    warmFrames();
    for (const p of ["fix the failing sql migration in the users table", "why is the build failing", "design a database schema for orders"]) {
      const r = await hook("claude-prompt", prompt(p));
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    }
    expect(savedSheets()).toEqual([]);
  });

  test("#taste forces a sheet and #notaste suppresses it", async () => {
    warmFrames();
    expect((await hook("claude-prompt", prompt("warm landing hero #taste"))).stdout).not.toBe("");
    expect((await hook("claude-prompt", prompt("design a warm landing hero #notaste"))).stdout).toBe("");
  });

  test("an empty library is silent, with a record for taste why and a metric", async () => {
    const r = await hook("claude-prompt", prompt("design a warm landing hero"));
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
    expect(readEvents(pathsOf(sb)).some((e) => e.e === "digest" && e.gated === true && e.injected === false)).toBe(true);
    expect(readDecision(pathsOf(sb))).toMatchObject({ fired: true, library_empty: true, harness: "claude-code", term: "design" });
    expect((await taste(sb, ["why"])).stdout).toContain("the library has no frames yet");
  });

  test("a design prompt that no saved frame is close to is silent, even with pinned frames, and taste why explains it", async () => {
    demoLibrary(20);
    const r = await hook("claude-prompt", prompt("design a xylograph zeppelin crest", { session_id: "s5" }));
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
    expect(savedSheets()).toEqual([]);
    expect(readEvents(pathsOf(sb)).some((e) => e.e === "digest" && e.gated === true && e.injected === false && e.chars === 0)).toBe(true);

    const why = await taste(sb, ["why"]);
    expect(why.code).toBe(0);
    const lines = why.stdout.split("\n");
    expect(lines[0]).toMatch(/^Last prompt  claude code · \d{1,2} \w{3} \d\d:\d\d · "design a xylograph zeppelin crest"$/);
    expect(lines[1]).toBe('Fired on     "design" (design work)');
    expect(lines[2]).toBe("Nothing handed over: no saved frame was close enough to this task.");
    expect(lines[3]).toStartWith("Hand it over anyway: taste digest --for");
    const json = (await taste(sb, ["why", "--json"])).json<any>();
    expect(json).toMatchObject({ sheet: null, nothing_handed_over: true, decision: { fired: true, harness: "claude-code", term: "design" } });
  });

  test("a session gets one sheet: later design prompts are silent, #taste and other sessions still get one", async () => {
    warmFrames();
    const ask = async (text: string, session_id: string) => (await hook("claude-prompt", prompt(text, { session_id }))).stdout;
    expect(await ask("design a warm landing hero", "one")).not.toBe("");
    expect(await ask("design a warm landing hero for the second page", "one")).toBe("");
    expect(await ask("warm landing hero #taste", "one")).not.toBe("");
    expect(await ask("design a warm landing hero", "two")).not.toBe("");
    expect((await taste(sb, ["why"])).stdout.split("\n")[0]).toBe("Lightwell: 3 references, run `taste why`");
  });

  test("a silent first prompt does not use up the session's sheet", async () => {
    warmFrames();
    expect((await hook("claude-prompt", prompt("design a xylograph zeppelin crest"))).stdout).toBe("");
    expect((await hook("claude-prompt", prompt("design a warm landing hero"))).stdout).not.toBe("");
  });

  test("the task head is left out of the record when store_task_head is off", async () => {
    warmFrames();
    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ digest: { store_task_head: false } }));
    await hook("claude-prompt", prompt("design an underwater poster in deep ocean blue"));
    expect(readDecision(pathsOf(sb))!.prompt_head).toBeNull();
    expect((await taste(sb, ["why"])).stdout).not.toContain("underwater");
  });

  test("a prompt that is not about design leaves no record and does not hide the last sheet", async () => {
    warmFrames();
    await hook("claude-prompt", prompt("design a warm landing hero"));
    await hook("claude-prompt", prompt("fix the failing sql migration in the users table"));
    expect(readDecision(pathsOf(sb))).toBeNull();
    expect((await taste(sb, ["why"])).stdout.split("\n")[0]).toBe("Lightwell: 3 references, run `taste why`");
  });

  test("fail open: bad input, odd input, a missing state folder and a broken cache all exit 0 and print nothing", async () => {
    warmFrames();
    for (const stdin of ["not json", "", "[]", "null", "{}", '{"prompt":42}', '{"prompt":"design a hero","cwd":7}'.replace("design a hero", "")]) {
      const r = await hook("claude-prompt", stdin);
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    }
    const noState = await hook("claude-prompt", prompt("design a warm landing hero"), { TASTE_STATE: "/nonexistent/state" });
    expect(noState.code).toBe(0);
    writeFileSync(join(sb.cache, "index.sqlite"), "this is not a database");
    const broken = await hook("claude-prompt", prompt("design a warm landing hero"));
    expect(broken.code).toBe(0);
    expect((await taste(sb, ["hook", "no-such-hook"], { stdin: "{}" })).code).toBe(0);
  });

  test("the reason for silence goes to hook.log", async () => {
    await hook("claude-prompt", "not json");
    expect(readFileSync(join(sb.logs, "hook.log"), "utf8")).toContain("claude-prompt stdin was not a JSON object");
  });

  test("the overall guard stops a slow hook and prints nothing", async () => {
    warmFrames();
    const r = await hook("claude-prompt", prompt("design a warm landing hero"), { TASTE_HOOK_GUARD_MS: "1" });
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
    expect(readFileSync(join(sb.logs, "hook.log"), "utf8")).toContain("guard of 1 ms");
  });

  test("a daemon that is up answers; one that hangs or has died falls back to the cache within the guard", async () => {
    warmFrames();
    const dm = await startDaemonProcess(sb);
    try {
      const viaDaemon = await hook("claude-prompt", prompt("design a warm landing hero", { session_id: "up" }), { TASTE_PORT: String(dm.port) });
      expect(viaDaemon.json<any>().systemMessage).toMatch(STAMP);
      const sheets = (await dm.get("/api/sheets")).json<{ items: Array<{ harness: string; event: string }> }>().items;
      expect(sheets.some((s) => s.harness === "claude-code" && s.event === "UserPromptSubmit")).toBe(true);
    } finally {
      await dm.stop();
    }

    const hang: Server = createServer((sock) => sock.on("error", () => {}));
    await new Promise<void>((r) => hang.listen(0, "127.0.0.1", () => r()));
    try {
      const port = (hang.address() as { port: number }).port;
      writeFileSync(join(sb.state, "daemon.json"), JSON.stringify({ pid: process.pid, port }));
      writeFileSync(join(sb.state, "token"), "tok\n");
      const t0 = performance.now();
      const slow = await hook("claude-prompt", prompt("design a warm landing hero", { session_id: "hung" }));
      expect(slow.json<any>().systemMessage).toMatch(STAMP);
      expect(performance.now() - t0).toBeLessThan(1500);
    } finally {
      hang.close();
    }
  });
});

describe("claude-session", () => {
  const session = (cwd: string, source = "startup") => JSON.stringify({ hook_event_name: "SessionStart", source, session_id: "t2", cwd });

  test("a project with frames kept for it gets a session card: stamp, patch, those frames only, under 1,500 characters, no systemMessage", async () => {
    demoLibrary(40);
    seedFrame(pathsOf(sb), { title: "Site hero study", fm: { for: "site", mood: ["warm", "soft"], palette: ["#f2d9b8"] } });
    const ui = join(sb.root, "site");
    mkdirSync(ui);
    const r = await hook("claude-session", session(ui));
    expect(r.code).toBe(0);
    const out = r.json<any>();
    expect(Object.keys(out)).toEqual(["hookSpecificOutput"]);
    expect(out.hookSpecificOutput.hookEventName).toBe("SessionStart");
    const card: string = out.hookSpecificOutput.additionalContext;
    const lines = card.split("\n");
    expect(lines[0]).toMatch(STAMP);
    expect(card.length).toBeLessThanOrEqual(1500);
    expect(lines.some((l) => l.startsWith("Patch: "))).toBe(true);
    expect(lines.filter((l) => /^\d\. /.test(l))).toEqual([expect.stringContaining("Site hero study")]);
    expect(lines.at(-1)).toMatch(/^More: MCP server "lightwell"/);
    const id = /^Sheet (s-\d{8}-\d{6}-[a-z2-7]{4})/m.exec(card)![1]!;
    expect(readSheet(pathsOf(sb), id)!.meta).toMatchObject({ harness: "claude-code", event: "SessionStart", session: "t2" });
  });

  test("a folder with no frames kept for it stays silent", async () => {
    demoLibrary(20);
    const plain = join(sb.root, "backend");
    mkdirSync(plain);
    writeFileSync(join(plain, "main.go"), "package main");
    const r = await hook("claude-session", session(plain));
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
  });

  test("a folder named like the project frames were kept for gets the card first with those frames", async () => {
    const paths = pathsOf(sb);
    seedFrame(paths, { title: "Beat tape cover study", fm: { for: "beat-tape", mood: ["grainy", "dusk"], palette: ["#2a1f2e"] } });
    const dir = join(sb.root, "beat-tape");
    mkdirSync(dir);
    const r = await hook("claude-session", session(dir, "resume"));
    expect(r.json<any>().hookSpecificOutput.additionalContext).toContain("1. Beat tape cover study");
  });

  test("a UI folder with no frames kept for it gets nothing, pinned groups or not", async () => {
    demoLibrary(30);
    const ui = join(sb.root, "site");
    mkdirSync(ui);
    writeFileSync(join(ui, "app.css"), "body{}");
    const r = await hook("claude-session", session(ui));
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
    expect(savedSheets()).toEqual([]);
  });

  test("session_card: false in config turns it off", async () => {
    seedFrame(pathsOf(sb), { title: "Kept for site", fm: { for: "site" } });
    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ digest: { session_card: false } }));
    const ui = join(sb.root, "site");
    mkdirSync(ui);
    writeFileSync(join(ui, "index.html"), "<html></html>");
    expect((await hook("claude-session", session(ui))).stdout).toBe("");
  });

  test("fail open: no cwd, a folder that does not exist, garbage input", async () => {
    demoLibrary(10);
    for (const stdin of ["", "nope", "{}", session("/nonexistent/folder")]) {
      const r = await hook("claude-session", stdin);
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    }
  });
});
