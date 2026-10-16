// @dr DR-27, DR-28
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readEvents } from "../../src/events.ts";
import { readDecision } from "../../src/core/decision.ts";
import { startDaemonProcess, pathsOf, type DaemonProc } from "../daemon-helpers.ts";
import { hasVision, withVision } from "../enrich-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
let dm: DaemonProc | null = null;
beforeEach(() => {
  sb = sandbox();
  dm = null;
});
afterEach(async () => {
  await dm?.stop();
  sb.cleanup();
});

const prompt = (text: string) => JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: text, session_id: "t1", cwd: "/tmp" });
const hook = (stdin: string, env: Record<string, string> = {}) => taste(sb, ["hook", "claude-prompt"], { stdin, env: { ...withVision, ...env } });

// design wording the keyword stage cannot see, and a plain engineering request of the same length
const QUIET = "I want the intro to feel like a quiet evening";
const POP = "make it pop a little more without making it loud";
const ENGINEERING = "the daemon exits with code 3 when the cache folder is read only, find out why";

function warmFrames(): void {
  const paths = pathsOf(sb);
  seedFrame(paths, { title: "Quiet evening intro", fm: { mood: ["dusk", "warm"], palette: ["#2a1f2e", "#d9a066"], note: "a quiet evening, soft dusk light" }, thumb: true });
  seedFrame(paths, { title: "Warm evening hero B", fm: { mood: ["dusk", "warm"], palette: ["#2a1f2e", "#d9a066"] } });
  seedFrame(paths, { title: "Warm evening hero C", fm: { mood: ["grainy", "warm"], palette: ["#2a1f2e"] } });
}

async function gateAnswers(api: DaemonProc, text: string): Promise<{ fires: boolean; via: string | null; margin: number | null; ms: number }> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const r = (await api.send("POST", "/api/gate", { prompt: text })).json<any>();
    if (r.margin !== null || Date.now() > deadline) return r;
    await Bun.sleep(100);
  }
}

describe.skipIf(!hasVision)("the second gate stage, through the daemon", () => {
  test("/api/gate: the keyword stage first, then the sentence vectors, and a short prompt is never sent to them", async () => {
    dm = await startDaemonProcess(sb, withVision);
    expect(await gateAnswers(dm, POP)).toMatchObject({ fires: true, via: "semantic" });
    const plain = await gateAnswers(dm, ENGINEERING);
    expect(plain).toMatchObject({ fires: false, via: null });
    expect(typeof plain.margin).toBe("number");
    expect((await dm.send("POST", "/api/gate", { prompt: "make a poster" })).json<any>()).toEqual({ fires: true, via: "keyword", margin: null, ms: 0 });
    expect((await dm.send("POST", "/api/gate", { prompt: "make it pop" })).json<any>()).toMatchObject({ fires: false, via: null, margin: null });
    expect((await dm.send("POST", "/api/gate", { prompt: `${POP} #notaste` })).json<any>()).toMatchObject({ fires: false, via: null, margin: null });
    expect((await dm.send("POST", "/api/gate", {})).status).toBe(400);
    const t0 = performance.now();
    const warm = (await dm.send("POST", "/api/gate", { prompt: QUIET })).json<any>();
    expect(warm.ms).toBeLessThan(50);
    expect(performance.now() - t0).toBeLessThan(250);
  }, 60_000);

  test("a design prompt with no design word gets a sheet when the daemon is up", async () => {
    warmFrames();
    dm = await startDaemonProcess(sb, withVision);
    await gateAnswers(dm, QUIET);
    const out = (await hook(prompt(QUIET), { TASTE_PORT: String(dm.port) })).json<any>();
    expect(out.systemMessage).toMatch(/^Lightwell: \d references?, run `taste why`$/);
    expect(out.hookSpecificOutput.additionalContext).toContain("Quiet evening intro");
    expect(readEvents(pathsOf(sb)).some((e) => e.e === "digest" && e.gated === true && e.injected === true)).toBe(true);
  }, 60_000);

  test("when nothing is close the stamp says so, and taste why names the way it fired", async () => {
    warmFrames();
    dm = await startDaemonProcess(sb, withVision);
    await gateAnswers(dm, POP);
    const out = (await hook(prompt(POP), { TASTE_PORT: String(dm.port) })).json<any>();
    expect(out.systemMessage).toBe("Lightwell: no close references, run `taste why`");
    expect(readDecision(pathsOf(sb))).toMatchObject({ fired: true, reason: "semantic" });
    expect((await taste(sb, ["why"])).stdout).toContain("Fired on     worded like design work");
  }, 60_000);

  test("an engineering prompt of the same length stays silent with the daemon up", async () => {
    warmFrames();
    dm = await startDaemonProcess(sb, withVision);
    await gateAnswers(dm, ENGINEERING);
    const r = await hook(prompt(ENGINEERING), { TASTE_PORT: String(dm.port) });
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
    expect(readDecision(pathsOf(sb))).toBeNull();
  }, 60_000);

  test("with no daemon the second stage cannot answer, so the hook stays silent and quick", async () => {
    warmFrames();
    const t0 = performance.now();
    const r = await hook(prompt(QUIET));
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
    expect(performance.now() - t0).toBeLessThan(1500);
  }, 30_000);
});
