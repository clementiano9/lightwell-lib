// @dr DR-13, DR-14, DR-16, DR-17, DR-20
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { dbPath } from "../../src/core/paths.ts";
import { ROOT, fixture, sandbox, taste, type Sandbox } from "../helpers.ts";
import { addFixture, addWait, getFrame, hasExiftool, hasFfmpeg, hasMagick, hasVision, media, withVision } from "../enrich-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const sizeOf = (path: string) => {
  const out = Bun.spawnSync(["/usr/bin/sips", "-g", "pixelWidth", "-g", "pixelHeight", path]).stdout.toString();
  return out.match(/\d+$/gm)!.map(Number);
};

describe.skipIf(!hasMagick)("thumbnails", () => {
  test("an AVIF gets a JPEG thumbnail of at most 640 px", async () => {
    const a = await addWait(sb, fixture("sample.avif"));
    const fm = await getFrame(sb, a.uid);
    expect(Math.max(...sizeOf(join(sb.home, fm.assets.thumb)))).toBeLessThanOrEqual(640);
    expect(fm.assets.thumb).toBe(`assets/${a.id}/thumb.jpg`);
    expect(fm.state).toBe(hasVision ? "fixed" : "developing");
  });

  test.skipIf(!hasFfmpeg)("a video gets a thumbnail and at least 2 keyframes at its cuts", async () => {
    const a = await addWait(sb, media("video", "cuts.mp4"));
    const fm = await getFrame(sb, a.uid);
    expect(fm.assets.extra.length).toBeGreaterThanOrEqual(2);
    expect(fm.assets.extra.length).toBeLessThanOrEqual(6);
    for (const k of fm.assets.extra) expect(existsSync(join(sb.home, k))).toBe(true);
    expect(readdirSync(join(sb.home, "assets", a.id)).sort()).toEqual(["key-01.jpg", "key-02.jpg", "original.mp4", "thumb.jpg"]);
    expect(fm.enrich.stages.palette).toBe("ok");
  });

  test.skipIf(!hasExiftool)("the thumbnail of a geotagged photo has no GPS", async () => {
    const a = await addWait(sb, fixture("gps.jpg"));
    const fm = await getFrame(sb, a.uid);
    expect(Bun.spawnSync(["exiftool", "-s3", "-GPSLatitude", join(sb.home, fm.assets.thumb)]).stdout.toString().length).toBe(0);
  });

  test("a thumbnail is rebuilt, never stacked, when the stage runs again", async () => {
    const a = await addWait(sb, fixture("cool-clean.png"));
    const before = readdirSync(join(sb.home, "assets", a.id)).sort();
    await taste(sb, ["enrich", "--uid", a.uid, "--stage", "thumb", "--json"], { env: withVision });
    expect(readdirSync(join(sb.home, "assets", a.id)).sort()).toEqual(before);
  });
});

describe.skipIf(!hasVision)("text and labels", () => {
  test("text in an image lands in ## Text seen exactly once", async () => {
    const a = await addWait(sb, media("images", "text-menu.png"));
    const body = (await taste(sb, ["get", a.uid, "--body"])).stdout;
    expect(body.match(/grainy dusk menu/gi)).toHaveLength(1);
    expect(body).toContain("## Text seen");
    expect((await getFrame(sb, a.uid)).summary).toContain("grainy dusk menu");
  });

  test("one large word becomes the wordmark tag, with a reason", async () => {
    const a = await addWait(sb, media("images", "wordmark.png"));
    const fm = await getFrame(sb, a.uid);
    expect(fm.tags).toContain("wordmark");
    expect(fm.tags_why.wordmark).toBeTruthy();
    expect(fm.tags.length).toBeLessThanOrEqual(7);
  });

  test("small interface text is text seen but not large type", async () => {
    const a = await addWait(sb, media("images", "ui-copy.png"));
    const fm = await getFrame(sb, a.uid);
    expect(fm.body).toContain("Notifications are turned off");
    expect(fm.tags).not.toContain("wordmark");
    expect(fm.tags).not.toContain("large type");
  });

  test("a search finds a frame by the words seen in it", async () => {
    await addWait(sb, media("images", "text-menu.png"));
    await addWait(sb, fixture("night.png"));
    const r = (await taste(sb, ["search", "dusk menu", "--json"], { env: withVision })).json();
    expect(r.results[0].title).toBe("text menu");
  });

  test("editing a note after enrichment keeps the text seen and refreshes search", async () => {
    const a = await addWait(sb, media("images", "text-menu.png"));
    await taste(sb, ["note", a.uid, "for the cover"]);
    const fm = await getFrame(sb, a.uid);
    expect(fm.body).toContain("grainy dusk menu");
    expect((await taste(sb, ["search", "cover", "--json"])).json().results[0].uid).toBe(a.uid);
  });
});

describe.skipIf(!hasVision || !hasMagick)("look-alike search", () => {
  const fixtures = ["dusk-grain", "cool-clean", "rose-flat", "night", "vivid"];

  test("the half-size copy of a frame finds the frame first", async () => {
    for (const f of fixtures) await addFixture(sb, `${f}.png`);
    const small = await addFixture(sb, "dusk-grain-small.png");
    const r = await taste(sb, ["search", "--like", small.uid, "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().results[0].title).toBe("dusk grain");
    expect(r.json().results[0].why).toBe("similar look");
    expect(r.json().results.map((x: any) => x.uid)).not.toContain(small.uid);
  });

  test("a frame without a feature print says what to do", async () => {
    const a = await addFixture(sb, "night.png", false);
    const r = await taste(sb, ["search", "--like", a.uid]);
    expect(r.code).toBe(5);
    expect(r.stderr).toContain("taste enrich");
  });

  test("vectors live in the cache only, and reindex --enrich-missing rebuilds them after the cache is gone", async () => {
    const a = await addFixture(sb, "dusk-grain.png");
    const b = await addFixture(sb, "dusk-grain-small.png");
    expect(readFileSync(a.file, "utf8")).not.toMatch(/data_b64|featureprint/);
    for (const f of readdirSync(sb.cache)) rmSync(join(sb.cache, f), { recursive: true, force: true });
    expect(existsSync(dbPath({ library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs }))).toBe(false);
    expect((await taste(sb, ["search", "--like", b.uid])).code).toBe(5);
    const re = (await taste(sb, ["reindex", "--enrich-missing", "--json"], { env: withVision })).json();
    expect(re.enrich_missing).toBe(2);
    expect((await taste(sb, ["search", "--like", b.uid, "--json"])).json().results[0].title).toBe("dusk grain");
  });
});

describe("network audit", () => {
  test("with the network denied every fixture is enriched and no request is counted", async () => {
    const env = { ...withVision, TASTE_NET: "deny" };
    const files = readdirSync(join(ROOT, "tests", "fixtures", "images"))
      .filter((f) => f.endsWith(".png"))
      .map((f) => join(ROOT, "tests", "fixtures", "images", f));
    files.push(media("audio", "voice.m4a"), media("video", "cuts.mp4"));
    for (const f of files) {
      const r = await taste(sb, ["add", f, "--wait", "--json"], { env });
      expect([0, 10]).toContain(r.code);
    }
    const stats = (await taste(sb, ["stats", "--json"], { env })).json();
    expect(stats.net_calls_total).toBe(0);
    expect(stats.enrich.frames).toBeGreaterThan(0);
    const list = (await taste(sb, ["list", "--json", "--limit", "100"], { env })).json();
    expect(list.items.filter((i: any) => i.enrich.done !== true)).toHaveLength(0);
    expect(list.items.length).toBeGreaterThanOrEqual(10);
  }, 120_000);

  test("only src/net/fetch.ts opens connections", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.ts$/.test(e.name) && !p.endsWith(join("src", "net", "fetch.ts")) && /fetch\(/.test(readFileSync(p, "utf8"))) hits.push(p);
      }
    };
    walk(join(ROOT, "src"));
    expect(hits).toEqual([]);
  });

  test("stats reports each metric as ok, miss or no data", async () => {
    const r = (await taste(sb, ["stats", "--json"])).json();
    expect(r.net_calls_total).toBe(0);
    const net = r.metrics.find((m: any) => m.event === "net");
    expect(net.status).toBe("no-data");
    const human = await taste(sb, ["stats"]);
    expect(human.stdout).toContain("network calls: 0");
  });
});
