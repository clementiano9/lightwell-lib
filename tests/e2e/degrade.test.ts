// @dr DR-13, DR-09, DR-26
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrameText } from "../../src/core/frame.ts";
import { validateFrame } from "../../src/core/schema.ts";
import { fixture, sandbox, taste, type Sandbox } from "../helpers.ts";
import { hasMagick, hasVision, media, withVision } from "../enrich-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const BARE = { PATH: "/usr/bin:/bin", TASTE_VISION: "/nonexistent" };
const add = async (path: string, extra: string[] = []) => (await taste(sb, ["add", path, "--json", ...extra])).json();

describe("graceful degradation", () => {
  test.skipIf(!hasVision)("a missing tool skips its stages, the frame keeps going and stays developing", async () => {
    const { uid } = await add(media("images", "text-menu.png"));
    const r = await taste(sb, ["enrich", "--uid", uid, "--json"], { env: BARE });
    expect(r.code).toBe(0);
    const j = r.json();
    expect(j.stages.ocr).toBe("skip:missing-lightwell-vision");
    expect(j.stages.palette).toBe("skip:missing-magick");
    expect(j.stages.thumb).toBe("ok");
    expect(j.stages.labels).toBe("skip:missing-lightwell-vision");
    expect(j.stages.vector).toBe("skip:missing-lightwell-vision");
    expect(j.done).toBe(true);
    expect((await taste(sb, ["get", uid, "--json"])).json().state).toBe("developing");
  });

  test.skipIf(!hasVision || !hasMagick)("reindex --enrich-missing retries only what was skipped and finishes the frame", async () => {
    const { uid } = await add(media("images", "text-menu.png"));
    await taste(sb, ["enrich", "--uid", uid, "--json"], { env: BARE });
    const re = await taste(sb, ["reindex", "--enrich-missing", "--json"], { env: withVision });
    expect(re.json().enrich_missing).toBe(1);
    const fm = (await taste(sb, ["get", uid, "--json"])).json();
    expect(fm.enrich.stages.ocr).toBe("ok");
    expect(fm.enrich.stages.palette).toBe("ok");
    expect(fm.state).toBe("fixed");
    expect((await taste(sb, ["reindex", "--enrich-missing", "--json"], { env: withVision })).json().enrich_missing).toBe(0);
  });

  test("the thumbnail falls back to sips when magick is absent, and stays small", async () => {
    const { uid, id } = await add(fixture("sample.avif"));
    const r = await taste(sb, ["enrich", "--uid", uid, "--json"], { env: BARE });
    expect(r.json().stages.thumb).toBe("ok");
    const thumb = join(sb.home, "assets", id, "thumb.jpg");
    const dims = Bun.spawnSync(["/usr/bin/sips", "-g", "pixelWidth", "-g", "pixelHeight", thumb]).stdout.toString().match(/\d+$/gm)!.map(Number);
    expect(Math.max(...dims)).toBeLessThanOrEqual(640);
  });

  test.skipIf(!hasMagick)("a PNG also gets a thumbnail through sips alone", async () => {
    const { uid, id } = await add(fixture("cool-clean.png"));
    expect((await taste(sb, ["enrich", "--uid", uid, "--json"], { env: BARE })).json().stages.thumb).toBe("ok");
    expect(readFileSync(join(sb.home, "assets", id, "thumb.jpg"))[0]).toBe(0xff);
  });

  test.skipIf(!hasVision)("without ffmpeg a video is skipped, not failed", async () => {
    const { uid } = await add(media("video", "cuts.mp4"));
    const j = (await taste(sb, ["enrich", "--uid", uid, "--json"], { env: BARE })).json();
    expect(j.stages.thumb).toBe("skip:missing-ffmpeg");
    expect(j.stages.palette).toBe("skip:no-image");
    expect(j.done).toBe(true);
  });

  test("audio without the vision helper keeps the audio and skips the transcript", async () => {
    const { uid } = await add(media("audio", "voice.m4a"));
    const j = (await taste(sb, ["enrich", "--uid", uid, "--json"], { env: BARE })).json();
    expect(j.stages.transcript).toBe("skip:missing-lightwell-vision");
    expect(j.stages.thumb).toBe("skip:not-visual");
    expect(j.done).toBe(true);
    expect((await taste(sb, ["get", uid, "--json"])).json().state).toBe("developing");
  });

  test.skipIf(!hasVision)("audio with the helper is transcribed, or skipped as speech-unavailable on a Mac without the model", async () => {
    const { uid } = await add(media("audio", "voice.m4a"));
    const j = (await taste(sb, ["enrich", "--uid", uid, "--json"], { env: withVision })).json();
    expect(["ok", "skip:speech-unavailable"]).toContain(j.stages.transcript);
    expect(j.stages.thumb).toBe("skip:not-visual");
    expect(j.done).toBe(true);
    expect((await taste(sb, ["get", uid, "--json"])).json().state).toBe("fixed");
  });

  test("a text frame needs no tools at all", async () => {
    const r = await taste(sb, ["add", "--text", "grainy dusk menu for the game", "--json"]);
    const { uid } = r.json();
    const j = (await taste(sb, ["enrich", "--uid", uid, "--json"], { env: BARE })).json();
    expect(j.stages.thumb).toBe("skip:not-visual");
    expect(j.stages.ocr).toBe("skip:no-image");
    expect(j.stages.tags).toBe("ok");
    expect(j.stages.vector).toBe("skip:missing-lightwell-vision");
    expect(j.done).toBe(true);
  });

  test.skipIf(!hasVision || !hasMagick)("add --wait runs the pipeline inline and reports the state it reached", async () => {
    const r = await taste(sb, ["add", media("images", "text-menu.png"), "--wait", "--json"], { env: withVision });
    expect(r.json().state).toBe("fixed");
    const frame = join(sb.home, "frames", `${r.json().id}.md`);
    const { fm } = parseFrameText(readFileSync(frame, "utf8"));
    expect(validateFrame(fm)).toEqual([]);
    expect(fm.enrich.done).toBe(true);
    expect(Object.keys(fm.enrich.stages)).toEqual(["meta", "thumb", "palette", "ocr", "labels", "vector", "transcript", "tags", "summary"]);
  });

  test("an unknown stage name is a usage error", async () => {
    const { uid } = await add(media("images", "text-menu.png"));
    expect((await taste(sb, ["enrich", "--uid", uid, "--stage", "bogus"])).code).toBe(2);
    expect((await taste(sb, ["enrich"])).code).toBe(2);
    expect((await taste(sb, ["enrich", "--uid", "01ARZ3NDEKTSV4RRFFQ69G5FAV"])).code).toBe(3);
  });
});
