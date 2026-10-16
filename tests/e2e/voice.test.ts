// @dr DR-05, DR-13
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { VISION, hasVision, media, withVision } from "../enrich-helpers.ts";

setDefaultTimeout(30_000);
const VOICE = media("audio", "voice.m4a");

interface Status {
  available: boolean;
  model_installed: boolean;
}

function visionStatus(): Status | null {
  if (!hasVision) return null;
  const r = Bun.spawnSync([VISION, "transcribe", "--status"]);
  try {
    return JSON.parse(r.stdout.toString()) as Status;
  } catch {
    return null;
  }
}

const status = visionStatus();
const speech = !!status?.available && !!status.model_installed;

let sb: Sandbox;
let scratch: string;
beforeAll(() => void (scratch = mkdtempSync(join(tmpdir(), "lw-voice-"))));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const vision = (...args: string[]) => {
  const r = Bun.spawnSync([VISION, ...args]);
  return { code: r.exitCode, out: r.stdout.toString(), json: () => JSON.parse(r.stdout.toString()) };
};

// Wraps the real helper but answers `transcribe` itself, so the stage can be tried against every exit code.
function fakeVision(exit: number, body: string): string {
  const file = join(scratch, `fake-vision-${exit}-${Math.random().toString(36).slice(2, 6)}`);
  writeFileSync(file, `#!/bin/sh\nif [ "$1" = transcribe ]; then echo '${body}'; exit ${exit}; fi\nexec "${VISION}" "$@"\n`);
  chmodSync(file, 0o755);
  return file;
}

describe("transcribe helper", () => {
  test.skipIf(!speech)("reads the fixture on the device", () => {
    const r = vision("transcribe", VOICE);
    expect(r.code).toBe(0);
    const j = r.json();
    expect(j.text.toLowerCase()).toContain("dusk light");
    expect(j.on_device).toBe(true);
    expect(j.engine).toBe("speech-transcriber");
  });

  test.skipIf(!hasVision)("reports a missing file with exit 3 and unreadable audio with exit 4", () => {
    expect(vision("transcribe", "/nonexistent.m4a").code).toBe(3);
    const bad = join(scratch, "not-audio.m4a");
    writeFileSync(bad, "this is not audio");
    const r = vision("transcribe", bad);
    expect(r.code).toBe(4);
    expect(r.json().error).toBe("unreadable_audio");
  });

  test.skipIf(!status?.available)("a language without an installed model is exit 5 speech-unavailable, never a download", () => {
    const r = vision("transcribe", VOICE, "--locale", "xx-XX");
    expect(r.code).toBe(5);
    expect(r.json().error).toBe("speech-unavailable");
    expect(vision("transcribe", "--status", "--locale", "xx-XX").json().available).toBe(false);
  });

  test.skipIf(!hasVision)("status never needs an audio file and never prompts", () => {
    const r = vision("transcribe", "--status");
    expect(r.code).toBe(0);
    expect(Object.keys(r.json())).toEqual(expect.arrayContaining(["available", "locale", "model_installed", "on_device"]));
  });
});

describe("voice frames", () => {
  test.skipIf(!speech)("an added voice note carries its transcript, a summary with its first words and no state left to finish", async () => {
    const r = await taste(sb, ["add", VOICE, "--wait", "--json"], { env: withVision });
    expect(r.code).toBe(0);
    const { uid } = r.json();
    const f = (await taste(sb, ["get", uid, "--json", "--body"])).json();
    expect(f.type).toMatch(/^(audio|voice)$/);
    expect(f.enrich.stages.transcript).toBe("ok");
    expect(f.enrich.done).toBe(true);
    expect(f.state).toBe("fixed");
    expect(f.title).toBe("voice");
    expect(f.summary).toBe("Audio; said: 'Keep the dusk light for the game menu.'.");
    const body = (await taste(sb, ["get", uid, "--body"])).stdout;
    expect(body).toContain("## Transcript");
    expect(body.toLowerCase()).toContain("dusk light");
  });

  test.skipIf(!speech)("a spoken note is found by the words in it, and ranks first for them", async () => {
    const { uid } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: withVision })).json();
    await taste(sb, ["add", "--text", "a note about palettes only", "--wait"], { env: withVision });
    for (const q of ["dusk light game menu", "game menu", "dusk"]) {
      const hit = (await taste(sb, ["search", q, "--json"], { env: withVision })).json();
      expect(hit.results[0].uid).toBe(uid);
    }
    const typed = (await taste(sb, ["search", "audio dusk", "--json"], { env: withVision })).json();
    expect(typed.results.map((x: any) => x.uid)).toContain(uid);
  });

  test.skipIf(!speech || !Bun.which("say") || !Bun.which("afconvert"))("a second recording is found by its own words, not the fixture's", async () => {
    const aiff = join(scratch, "poster.aiff");
    const m4a = join(scratch, "Recording 12.m4a");
    Bun.spawnSync(["say", "-o", aiff, "the poster needs a dusty rose card and a quiet grotesque wordmark. Then remember the weekend."]);
    Bun.spawnSync(["afconvert", "-f", "m4af", "-d", "aac", aiff, m4a]);
    await taste(sb, ["add", VOICE, "--wait"], { env: withVision });
    const { uid } = (await taste(sb, ["add", m4a, "--wait", "--json"], { env: withVision })).json();
    const hit = (await taste(sb, ["search", "grotesque wordmark weekend", "--json"], { env: withVision })).json();
    expect(hit.results[0].uid).toBe(uid);
    const body = (await taste(sb, ["get", uid, "--body"])).stdout;
    expect(body.toLowerCase()).toMatch(/word ?mark\W+then remember/);
  });

  test.skipIf(!speech)("an owner title and note are never replaced by the transcript", async () => {
    const { uid } = (await taste(sb, ["add", VOICE, "--title", "Menu idea", "--note", "for the warm build", "--wait", "--json"], { env: withVision })).json();
    const f = (await taste(sb, ["get", uid, "--json"])).json();
    expect(f.title).toBe("Menu idea");
    expect(f.note).toBe("for the warm build");
    expect(f.enrich.stages.transcript).toBe("ok");
  });

  test.skipIf(!speech)("with the network denied the transcript still arrives and nothing leaves the Mac", async () => {
    const { uid } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: { ...withVision, TASTE_NET: "deny" } })).json();
    expect((await taste(sb, ["get", uid, "--json"])).json().enrich.stages.transcript).toBe("ok");
    expect((await taste(sb, ["stats", "--json"])).json().net_calls_total).toBe(0);
  });
});

describe("when speech cannot run", () => {
  test.skipIf(!hasVision)("exit 5 skips the stage, keeps the audio, and a later run with speech back fills it in", async () => {
    const down = fakeVision(5, '{"error":"speech-unavailable","reason":"model-not-installed"}');
    const { uid, id } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: { TASTE_VISION: down } })).json();
    const f = (await taste(sb, ["get", uid, "--json"])).json();
    expect(f.enrich.stages.transcript).toBe("skip:speech-unavailable");
    expect(f.enrich.done).toBe(true);
    expect(f.state).not.toBe("failed");
    expect(existsSync(join(sb.home, "assets", id, "original.m4a"))).toBe(true);
    if (!speech) return;
    const re = await taste(sb, ["reindex", "--enrich-missing", "--json"], { env: withVision });
    expect(re.code).toBe(0);
    const again = (await taste(sb, ["get", uid, "--json", "--body"])).json();
    expect(again.enrich.stages.transcript).toBe("ok");
    const hit = (await taste(sb, ["search", "dusk light game menu", "--json"], { env: withVision })).json();
    expect(hit.results[0].uid).toBe(uid);
  });

  test.skipIf(!hasVision)("unreadable audio is a skip, not a retry loop", async () => {
    const bad = fakeVision(4, '{"error":"unreadable_audio"}');
    const { uid } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: { TASTE_VISION: bad } })).json();
    const j = (await taste(sb, ["enrich", "--uid", uid, "--json"], { env: { TASTE_VISION: bad } })).json();
    expect(j.stages.transcript).toBe("skip:unreadable-audio");
    expect(j.attempts.transcript ?? 1).toBeLessThanOrEqual(1);
  });

  test.skipIf(!hasVision)("a crash inside the helper ends as error:..., the frame is kept and the other stages finish", async () => {
    const crash = fakeVision(1, '{"error":"analyzer_failed"}');
    const { uid } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: { TASTE_VISION: crash, TASTE_TEST_BACKOFF_MS: "5" } })).json();
    const f = (await taste(sb, ["get", uid, "--json"])).json();
    expect(f.enrich.stages.transcript).toBe("error:vision-exit-1");
    expect(f.enrich.stages.tags).toBe("ok");
    expect(f.enrich.stages.summary).toBe("ok");
    expect(f.state).not.toBe("failed");
  });

  test("with no helper at all the voice note is kept and the stage names the missing tool", async () => {
    const { uid } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: { TASTE_VISION: "/nonexistent" } })).json();
    const f = (await taste(sb, ["get", uid, "--json"])).json();
    expect(f.enrich.stages.transcript).toBe("skip:missing-lightwell-vision");
    expect(f.state).toBe("developing");
  });
});

describe("first voice note with the speech model missing", () => {
  // Reports the model as missing, logs every --install-model call, and passes everything else to the real helper.
  function missingModelVision(log: string): string {
    const file = join(scratch, `model-missing-${Math.random().toString(36).slice(2, 6)}`);
    const script = [
      "#!/bin/sh",
      'if [ "$1" = transcribe ]; then',
      '  case "$*" in',
      `    *--install-model*) echo install >> "${log}"; echo '{}'; exit 0;;`,
      `    *--status*) echo '{"available":true,"model_installed":false,"supported":true}'; exit 0;;`,
      `    *) echo '{"error":"speech-unavailable","reason":"model-not-installed"}'; exit 5;;`,
      "  esac",
      "fi",
      `exec "${VISION}" "$@"`,
      "",
    ].join("\n");
    writeFileSync(file, script);
    chmodSync(file, 0o755);
    return file;
  }
  const calls = (log: string): number => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).length : 0);
  const settle = () => new Promise((r) => setTimeout(r, 400));

  test.skipIf(!hasVision)("starts one model install, skips with a retriable reason, and does not start another within 24 h", async () => {
    const log = join(scratch, "installs.log");
    rmSync(log, { force: true });
    const stub = missingModelVision(log);
    const { uid } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: { TASTE_VISION: stub, TASTE_TEST_ALLOW_SPEECH_INSTALL: "1" } })).json();
    await settle();
    expect((await taste(sb, ["get", uid, "--json"])).json().enrich.stages.transcript).toBe("skip:speech-unavailable-model-downloading");
    expect(calls(log)).toBe(1);
    expect(existsSync(join(sb.state, "speech-install.json"))).toBe(true);

    const re = await taste(sb, ["reindex", "--enrich-missing", "--json"], { env: { TASTE_VISION: stub, TASTE_TEST_ALLOW_SPEECH_INSTALL: "1" } });
    expect(re.code).toBe(0);
    await settle();
    expect((await taste(sb, ["get", uid, "--json"])).json().enrich.stages.transcript).toBe("skip:speech-unavailable-model-downloading");
    expect(calls(log)).toBe(1);
  });

  test.skipIf(!hasVision)("a sandbox run with only TASTE_VISION set starts no install", async () => {
    const log = join(scratch, "installs-optout.log");
    rmSync(log, { force: true });
    const stub = missingModelVision(log);
    const { uid } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: { TASTE_VISION: stub } })).json();
    await settle();
    expect((await taste(sb, ["get", uid, "--json"])).json().enrich.stages.transcript).toBe("skip:speech-unavailable");
    expect(calls(log)).toBe(0);
    expect(existsSync(join(sb.state, "speech-install.json"))).toBe(false);
  });

  test.skipIf(!hasVision)("with the network denied no install starts and the skip stays plain", async () => {
    const log = join(scratch, "installs-denied.log");
    rmSync(log, { force: true });
    const stub = missingModelVision(log);
    const { uid } = (await taste(sb, ["add", VOICE, "--wait", "--json"], { env: { TASTE_VISION: stub, TASTE_NET: "deny", TASTE_TEST_ALLOW_SPEECH_INSTALL: "1" } })).json();
    await settle();
    expect((await taste(sb, ["get", uid, "--json"])).json().enrich.stages.transcript).toBe("skip:speech-unavailable");
    expect(calls(log)).toBe(0);
    expect(existsSync(join(sb.state, "speech-install.json"))).toBe(false);
  });
});
