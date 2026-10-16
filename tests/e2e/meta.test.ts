// @dr DR-13, DR-14
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fullMedia } from "../../src/enrich/fullmedia.ts";
import { captionsToText, parseHtml } from "../../src/enrich/stages/meta.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { startFixtureServer, type FixtureServer } from "../fixtures/serve.ts";
import { FAKE_YTDLP, getFrame, hasExiftool, hasMagick, hasVision, media, withVision } from "../enrich-helpers.ts";

let server: FixtureServer;
beforeAll(() => void (server = startFixtureServer()));
afterAll(() => server.stop());

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const fast = { ...withVision, TASTE_TEST_BACKOFF_MS: "1" };
const addUrl = async (url: string, env: Record<string, string> = {}) => {
  const r = await taste(sb, ["add", url, "--json"], { env });
  return r.json();
};
const enrich = async (uid: string, env: Record<string, string> = {}) => taste(sb, ["enrich", "--uid", uid, "--json"], { env: { ...fast, ...env } });

describe("page metadata", () => {
  test("parseHtml reads Open Graph tags, falls back to the title element, and caps the excerpt", async () => {
    const og = await parseHtml(readFileSync(media("pages", "og.html"), "utf8"), "http://x.test/og.html");
    expect(og.title).toBe("Dusk Poster");
    expect(og.site).toBe("Fox Studio Notes");
    expect(og.imageUrl).toBe("http://x.test/img.png");
    expect(og.excerpt.length).toBeGreaterThan(500);
    expect(og.excerpt.length).toBeLessThanOrEqual(2000);
    const plain = await parseHtml(readFileSync(media("pages", "no-og.html"), "utf8"), "http://x.test/no-og.html");
    expect(plain.title).toBe("Plain Title Page");
    expect(plain.imageUrl).toBeNull();
  });

  test.skipIf(!hasMagick || !hasVision)("og.html gives the title, a thumbnail from og:image, and a capped ## Page", async () => {
    const { uid } = await addUrl(`${server.url}/og.html`);
    const r = await enrich(uid);
    expect(r.code).toBe(0);
    expect(r.json().stages.meta).toBe("ok");
    expect(r.json().stages.thumb).toBe("ok");
    expect(r.json().net.byStage.meta).toBe(2);
    const fm = await getFrame(sb, uid);
    expect(fm.title).toBe("Dusk Poster");
    expect(fm.title_by).toBe("auto");
    expect(fm.source).toEqual({ url: `${server.url}/og.html`, app: "Fox Studio Notes", context: null });
    expect(existsSync(join(sb.home, fm.assets.thumb))).toBe(true);
    expect(fm.assets.original).toBeNull();
    const page = /## Page\n([\s\S]*)$/.exec(fm.body)![1]!.trim();
    expect(page.length).toBeGreaterThan(0);
    expect(page.length).toBeLessThanOrEqual(2000);
    expect(fm.body.startsWith("# Dusk Poster\n")).toBe(true);
    expect(fm.palette.length).toBeGreaterThan(0);
  });

  test("no-og.html uses the title element and has no thumbnail", async () => {
    const { uid } = await addUrl(`${server.url}/no-og.html`);
    const r = await enrich(uid);
    expect(r.json().stages.meta).toBe("ok");
    expect(r.json().stages.thumb).toBe("skip:no-image");
    expect(r.json().net.byStage.meta).toBe(1);
    expect((await getFrame(sb, uid)).title).toBe("Plain Title Page");
  });

  test("an owner title is never replaced by the page title", async () => {
    const r = await taste(sb, ["add", `${server.url}/og.html`, "--title", "My poster", "--json"]);
    await enrich(r.json().uid);
    const fm = await getFrame(sb, r.json().uid);
    expect(fm.title).toBe("My poster");
    expect(fm.title_by).toBe("owner");
    expect(fm.body.startsWith("# My poster\n")).toBe(true);
  });

  test("a dead link ends in an error after three tries and the frame is kept", async () => {
    const { uid } = await addUrl(`${server.url}/gone.html`);
    const r = await enrich(uid);
    expect(r.code).toBe(10);
    expect(r.json().stages.meta).toBe("error:http-404");
    expect(r.json().attempts.meta).toBe(3);
    expect(r.json().net.byStage.meta).toBe(3);
    expect(r.json().done).toBe(false);
    expect((await getFrame(sb, uid)).state).toBe("developing");
  });

  test("a page over 5 MB is refused", async () => {
    const { uid } = await addUrl(`${server.url}/big.html`);
    expect((await enrich(uid)).json().stages.meta).toBe("error:too-large");
  });

  test("TASTE_NET=deny makes no request at all and skips cleanly", async () => {
    const { uid } = await addUrl(`${server.url}/og.html`);
    const before = server.hits.length;
    const r = await enrich(uid, { TASTE_NET: "deny" });
    expect(r.json().stages.meta).toBe("skip:net-denied");
    expect(r.json().net.total).toBe(0);
    expect(server.hits.length).toBe(before);
    expect(r.json().done).toBe(true);
  });
});

describe("video pages", () => {
  test.skipIf(!hasMagick || !hasVision)("a video link gets captions and a thumbnail without downloading media", async () => {
    const log = join(sb.root, "ytdlp.log");
    const env = { TASTE_YTDLP: FAKE_YTDLP, FAKE_YTDLP_LOG: log };
    const { uid, id, type } = await addUrl("https://www.youtube.com/watch?v=x", env);
    expect(type).toBe("video");
    const r = await enrich(uid, env);
    expect(r.json().stages.meta).toBe("ok");
    expect(r.json().stages.thumb).toBe("ok");
    const fm = await getFrame(sb, uid);
    expect(fm.title).toBe("Dusk Poster Reel");
    expect(fm.source.app).toBe("Fox Studio");
    expect(fm.body).toContain("## Transcript\nKeep the dusk light for the game menu");
    expect(fm.tags).toContain("poster");
    expect(fm.tags).not.toContain("warm light colour grade");
    const files = readdirSync(join(sb.home, "assets", id));
    expect(files).toEqual(["thumb.jpg"]);
    const args = readFileSync(log, "utf8");
    expect(args).toContain("--skip-download");
    expect(args).toContain("--write-info-json");
    expect(args).toContain("--write-subs");
    expect(args).not.toMatch(/--no-skip-download|-f /);
    expect(r.json().net.byStage.meta).toBe(1);
  });

  test("with the network denied a video link is skipped before yt-dlp runs", async () => {
    const log = join(sb.root, "ytdlp.log");
    const env = { TASTE_YTDLP: FAKE_YTDLP, FAKE_YTDLP_LOG: log, TASTE_NET: "deny" };
    const { uid } = await addUrl("https://www.youtube.com/watch?v=x", env);
    const r = await enrich(uid, env);
    expect(r.json().stages.meta).toBe("skip:net-denied");
    expect(r.json().net.total).toBe(0);
    expect(existsSync(log)).toBe(false);
  });

  test("captions: cues repeat in rolling subtitles and are collapsed", () => {
    const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000 align:start\n<c>Keep the dusk light</c>\n\n00:00:02.000 --> 00:00:04.000\nKeep the dusk light\nfor the game menu\n\n00:00:04.000 --> 00:00:06.000\nfor the game menu\n";
    expect(captionsToText(vtt)).toBe("Keep the dusk light for the game menu");
  });
});

describe("photos", () => {
  test.skipIf(!hasMagick)("GPS from a photo never reaches the frame or its thumbnail", async () => {
    const gps = media("images", "gps.jpg");
    if (hasExiftool) {
      const src = Bun.spawnSync(["exiftool", "-s3", "-GPSLatitude", gps]).stdout.toString().trim();
      expect(src).not.toBe("");
    }
    const r = await taste(sb, ["add", gps, "--wait", "--json"], { env: withVision });
    const text = readFileSync(r.json().path, "utf8");
    expect(text).not.toMatch(/latitude|longitude|38\.72|9\.14/i);
    const fm = await getFrame(sb, r.json().uid);
    const thumb = join(sb.home, fm.assets.thumb);
    expect(existsSync(thumb)).toBe(true);
    if (hasExiftool) expect(Bun.spawnSync(["exiftool", "-s3", "-GPSLatitude", "-GPSLongitude", thumb]).stdout.toString().trim()).toBe("");
    // The original is copied untouched: it is the owner's file.
    expect(readFileSync(join(sb.home, fm.assets.original)).equals(readFileSync(gps))).toBe(true);
    rmSync(thumb);
  });
});

describe("full media (only after the owner asks)", () => {
  const paths = () => ({ library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs });

  test("a video link is fetched on request, never during enrichment", async () => {
    const log = join(sb.root, "ytdlp.log");
    const env = { TASTE_YTDLP: FAKE_YTDLP, FAKE_YTDLP_LOG: log };
    const { uid, id } = await addUrl("https://www.youtube.com/watch?v=x", env);
    await enrich(uid, env);
    expect(existsSync(join(sb.home, "assets", id, "full"))).toBe(false);
    expect((await getFrame(sb, uid)).assets.full_media).toBe(false);
    await fullMedia(paths(), `frames/${id}.md`, { env: { ...process.env, ...env } });
    expect(readdirSync(join(sb.home, "assets", id, "full"))).toEqual(["fakeid.mp4"]);
    const fm = await getFrame(sb, uid);
    expect(fm.assets.full_media).toBe(true);
    expect(fm.assets.thumb).toBeTruthy();
    const lines = readFileSync(log, "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).not.toContain("--skip-download");
    expect(lines[1]).toContain("height<=720");
  });

  test("a page gives its full-size preview image, and asking twice does nothing more", async () => {
    const { uid, id } = await addUrl(`${server.url}/og.html`);
    await fullMedia(paths(), `frames/${id}.md`);
    expect(readdirSync(join(sb.home, "assets", id, "full"))).toEqual(["image.png"]);
    expect((await getFrame(sb, uid)).assets.full_media).toBe(true);
    const hits = server.hits.length;
    await fullMedia(paths(), `frames/${id}.md`);
    expect(server.hits.length).toBe(hits);
  });

  test("with the network denied nothing is fetched and the flag stays off", async () => {
    const { uid, id } = await addUrl(`${server.url}/og.html`);
    await expect(fullMedia(paths(), `frames/${id}.md`, { env: { ...process.env, TASTE_NET: "deny" } })).rejects.toThrow("denied");
    expect((await getFrame(sb, uid)).assets?.full_media ?? false).toBe(false);
  });

  test("a frame that came from a file already holds its original", async () => {
    const r = await taste(sb, ["add", media("images", "night.png"), "--json"]);
    await fullMedia(paths(), `frames/${r.json().id}.md`);
    expect(existsSync(join(sb.home, "assets", r.json().id, "full"))).toBe(false);
  });
});
