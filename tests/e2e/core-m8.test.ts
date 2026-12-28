// @dr DR-07, DR-13, DR-14, DR-17, DR-20
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyDaemonPatch } from "../../src/core/merge.ts";
import { parseFrameText, updateFrameFile } from "../../src/core/frame.ts";
import { FULL_MEDIA_REASONS, FullMediaError } from "../../src/core/fullmedia-status.ts";
import { tagReason } from "../../src/enrich/stages/cloud.ts";
import { apiFor, startTestDaemon, type TestDaemon } from "../daemon-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { addWait, hasMagick, hasVision, media } from "../enrich-helpers.ts";
import { seedFrame } from "../seed-helpers.ts";
import { pathsOf } from "../daemon-helpers.ts";

let sb: Sandbox;
let td: TestDaemon | null = null;
beforeEach(() => void (sb = sandbox()));
afterEach(async () => {
  await td?.stop();
  td = null;
  sb.cleanup();
});

const FAKE_CLAUDE = join(import.meta.dir, "..", "fixtures", "bin", "fake-claude");
const configure = (cloud: Record<string, unknown>) => writeFileSync(join(sb.state, "config.json"), JSON.stringify({ cloud }));
const fmOf = (file: string) => parseFrameText(readFileSync(file, "utf8")).fm;
const canRun = () => hasVision && hasMagick;
const until = async (ok: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 200; i++) {
    if (await ok()) return;
    await Bun.sleep(50);
  }
  throw new Error("timed out waiting");
};

describe("GET /api/search paging", () => {
  test("pages neither overlap nor skip, total counts every match and types ignores the type filter", async () => {
    const paths = pathsOf(sb);
    // More matches than one full-text candidate list, with many equal scores.
    for (let i = 0; i < 230; i++) seedFrame(paths, { title: `poster ${i}`, daysAgo: i % 5, fm: { type: i % 10 === 0 ? "screenshot" : "image" } });
    td = await startTestDaemon(sb);
    const seen: string[] = [];
    for (let offset = 0; offset < 230; offset += 100) {
      const j = (await td.get(`/api/search?q=poster&limit=100&offset=${offset}`)).json();
      expect(j.total).toBe(230);
      expect(j.types).toEqual({ image: 207, screenshot: 23 });
      seen.push(...j.results.map((r: { uid: string }) => r.uid));
    }
    expect(seen).toHaveLength(230);
    expect(new Set(seen).size).toBe(230);
    const small = (await td.get("/api/search?q=poster&limit=7&offset=100")).json();
    expect(small.results.map((r: { uid: string }) => r.uid)).toEqual(seen.slice(100, 107));
    const shots = (await td.get("/api/search?q=poster&type=screenshot&limit=500")).json();
    expect(shots.total).toBe(23);
    expect(shots.results).toHaveLength(23);
    expect(shots.types).toEqual({ image: 207, screenshot: 23 });
    expect((await td.get("/api/search?q=poster&offset=-1")).status).toBe(400);
  });
});

describe("owner mood and palette", () => {
  test("an owner edit survives enrichment, clears the same automatic tag, and null gives it back", async () => {
    const f = seedFrame(pathsOf(sb), {
      fm: { light: { temperature: 0.8, brightness: 0.2, grain: 0.1, saturation: 0.5 }, mood: ["warm", "dark"], palette: ["#111111"], tags: ["quiet", "poster"], tags_why: { quiet: "your word in title" } },
    });
    td = await startTestDaemon(sb);
    const r = await td.send("PATCH", `/api/clips/${f.uid}`, { mood: ["Quiet", "odd one"], palette: ["#AA0000"] });
    expect(r.status).toBe(200);
    expect(r.json()).toMatchObject({ mood: ["quiet", "odd one"], mood_by: "owner", palette: ["#aa0000"], palette_by: "owner", tags: ["poster"] });

    applyDaemonPatch(f.file, { mood: ["cool", "soft"], palette: ["#00ff00"], palette_names: ["green"], mood_by: undefined, tags: ["quiet", "card"] });
    expect(fmOf(f.file)).toMatchObject({ mood: ["quiet", "odd one"], palette: ["#aa0000"], tags: ["card"] });

    const back = (await td.send("PATCH", `/api/clips/${f.uid}`, { mood: null })).json();
    expect(back.mood_by).toBeUndefined();
    expect(back.mood).toContain("warm");
    expect((await td.send("PATCH", `/api/clips/${f.uid}`, { mood: ["a", "b", "c", "d", "e"] })).status).toBe(400);
    expect((await td.send("PATCH", `/api/clips/${f.uid}`, { palette: ["red"] })).status).toBe(400);
    // one owner word is a valid frame
    expect((await td.send("PATCH", `/api/clips/${f.uid}`, { mood: ["quiet"] })).status).toBe(200);
    expect((await td.get(`/api/clips/${f.uid}`)).status).toBe(200);
  });

  test.skipIf(!canRun())("palette null reads the colours from the image again", async () => {
    const { uid } = await addWait(sb, media("images", "rose-flat.png"));
    const auto = (await taste(sb, ["get", uid, "--json"])).json().palette;
    td = await startTestDaemon(sb);
    await td.send("PATCH", `/api/clips/${uid}`, { palette: ["#000000"] });
    const back = (await td.send("PATCH", `/api/clips/${uid}`, { palette: null })).json();
    expect(back.palette_by).toBeUndefined();
    expect(back.palette).toEqual(auto);
  });

  test("GET /api/projects lists the projects in use, most recent first", async () => {
    const paths = pathsOf(sb);
    seedFrame(paths, { title: "a", daysAgo: 3, fm: { for: "fox" } });
    seedFrame(paths, { title: "b", daysAgo: 1, fm: { for: "heron" } });
    seedFrame(paths, { title: "c", daysAgo: 2, fm: { for: "fox" } });
    seedFrame(paths, { title: "d" });
    td = await startTestDaemon(sb);
    expect((await td.get("/api/projects")).json<{ items: string[] }>()).toEqual({ items: ["heron", "fox"] });
  });
});

describe("full media status", () => {
  test("fetching, a failure kept across a restart, and a retry that clears it", async () => {
    const f = seedFrame(pathsOf(sb), { fm: { type: "video", source: { url: "https://example.com/v", app: null, context: null } } });
    let settle: (e?: Error) => void = () => {};
    const enricher = { name: "stub", enrich: async () => {}, fullMedia: () => new Promise<void>((ok, no) => (settle = (e) => (e ? no(e) : ok()))) };
    td = await startTestDaemon(sb, { enricher });
    const status = async () => (await td!.get(`/api/clips/${f.uid}`)).json().full_media;
    expect(await status()).toEqual({ status: "none" });
    await td.send("POST", `/api/clips/${f.uid}/full-media`, { confirm: true });
    expect(await status()).toEqual({ status: "fetching" });
    settle(new FullMediaError("refused"));
    await until(async () => (await status()).status === "failed");
    await td.stop();
    td = await startTestDaemon(sb, { enricher });
    expect(await status()).toEqual({ status: "failed", reason: FULL_MEDIA_REASONS.refused });
    await td.send("POST", `/api/clips/${f.uid}/full-media`, { confirm: true });
    expect(await status()).toEqual({ status: "fetching" });
    updateFrameFile(f.file, (doc) => void (doc.fm.assets = { original: null, thumb: null, extra: [], full_media: true }));
    settle();
    await until(async () => (await status()).status === "kept");
  });
});

describe("cloud record", () => {
  test.skipIf(!canRun())("a claude CLI call is counted once, and TASTE_NET=deny refuses it", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    updateFrameFile(file, (doc) => void (doc.fm.cloud = "on"));
    configure({ enabled: true, provider: "cli" });
    const log = join(sb.root, "claude.log");
    const env = { TASTE_CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_LOG: log };
    const denied = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { ...env, TASTE_NET: "deny" } });
    expect(denied.json().stages.cloud).toBe("skip:net-denied");
    expect(fmOf(file).cloud).toBe("on");
    expect(() => readFileSync(log)).toThrow();

    const sent = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env });
    expect(sent.json().net.byStage).toEqual({ cloud: 1 });
    expect((await taste(sb, ["stats", "--json"])).json().net_by_stage.cloud).toBe(1);
    const doctor = JSON.parse((await taste(sb, ["doctor", "--json"])).stdout);
    expect(doctor.sent.total).toBe(1);
    expect(doctor.sent.last_at).not.toBeNull();
  });

  test("returned frames give the lower bound for sends that were never counted", async () => {
    const paths = pathsOf(sb);
    seedFrame(paths, { title: "a", fm: { cloud: "returned" } });
    seedFrame(paths, { title: "b", fm: { cloud: "returned" } });
    td = await startTestDaemon(sb);
    expect((await apiFor(td.port, td.token).get("/api/doctor")).json().sent).toEqual({ total: 2, last_at: null });
  });
});

describe("group cloud switch", () => {
  const run = async (uid: string) => (await taste(sb, ["enrich", "--uid", uid, "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE } })).json();
  const group = async (slug: string, cloud: "on" | "off" | null) => (await td!.send("PATCH", `/api/strips/${slug}`, { cloud })).json();

  test.skipIf(!canRun())("off wins, on counts for members, a returned member is not sent again", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    configure({ enabled: true, provider: "cli" });
    td = await startTestDaemon(sb);
    expect((await td.send("POST", "/api/strips", { title: "Private", members: [uid] })).status).toBe(201);
    expect((await group("private", "off")).cloud).toBe("off");
    updateFrameFile(file, (doc) => void (doc.fm.cloud = "on"));
    expect((await run(uid)).stages.cloud).toBeUndefined();
    expect(fmOf(file).cloud).toBe("on");

    updateFrameFile(file, (doc) => void (doc.fm.cloud = "off"));
    expect((await group("private", "on")).cloud).toBe("on");
    expect((await run(uid)).stages.cloud).toBe("ok");
    expect(fmOf(file).cloud).toBe("returned");
    await group("private", "on");
    expect((await run(uid)).ran).not.toContain("cloud");
    expect((await group("private", null)).cloud).toBeNull();
  });

  test.skipIf(!canRun())("the owner's stop on one picture wins over a group that always sends, until it is switched on again", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    configure({ enabled: true });
    td = await startTestDaemon(sb);
    await td.send("POST", "/api/strips", { title: "Shared", members: [uid] });
    await td.send("PATCH", `/api/clips/${uid}`, { cloud: "off" });
    expect(fmOf(file)).toMatchObject({ cloud: "off", cloud_by: "owner" });
    await group("shared", "on");
    expect((await run(uid)).stages.cloud).not.toBe("ok");
    expect(fmOf(file)).toMatchObject({ cloud: "off", cloud_by: "owner" });
    await td.send("PATCH", `/api/clips/${uid}`, { cloud: "on" });
    expect(fmOf(file).cloud_by).toBeUndefined();
    expect((await run(uid)).stages.cloud).toBe("ok");
  });

  test.skipIf(!canRun())("a group switched on does nothing while the cloud model is off", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    configure({ enabled: false });
    td = await startTestDaemon(sb);
    await td.send("POST", "/api/strips", { title: "Shared", members: [uid] });
    await group("shared", "on");
    expect((await run(uid)).stages.cloud).toBe("skip:cloud-off");
    expect(fmOf(file).cloud).toBe("off");
  });
});

describe("tag reasons", () => {
  test("a phrase is kept short with its lane, and old values read as sentences", async () => {
    const seen = [{ tag: "Brutalist", saw: "Hard black borders and offset shadows on every panel here today." }];
    const why = tagReason("style", "brutalist", seen, "haiku");
    expect(why).toBe("style: Hard black borders and offset shadows on every");
    expect(why.length).toBeLessThanOrEqual(60);
    expect(tagReason("layout", "bento grid", seen, "haiku")).toBe("layout, from haiku");

    const f = seedFrame(pathsOf(sb), { fm: { tags: ["brutalist", "poster"], tags_why: { brutalist: why, poster: "category, from haiku" } } });
    td = await startTestDaemon(sb);
    expect((await td.get(`/api/clips/${f.uid}`)).json().tags_why).toEqual({ brutalist: "Hard black borders and offset shadows on every", poster: "Claude chose this as the category" });
    expect(fmOf(f.file).tags_why.poster).toBe("category, from haiku");
  });
});
