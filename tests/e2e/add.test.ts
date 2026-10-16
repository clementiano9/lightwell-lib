// @dr DR-03, DR-07, DR-08, DR-35
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrameText } from "../../src/core/frame.ts";
import { ingest, sniffImageExt, titleFromFilename, titleFromText, titleFromUrl, typeForFile } from "../../src/core/ingest.ts";
import { validateFrame } from "../../src/core/schema.ts";
import { fixture, frameFiles, IMAGES, ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const readFrame = (name: string) => parseFrameText(readFileSync(join(sb.home, "frames", name), "utf8"));

describe("taste add", () => {
  test("a file becomes a latent, valid frame and the original is copied byte for byte", async () => {
    const r = await taste(sb, ["add", fixture("dusk-grain.png"), "--json"]);
    expect(r.code).toBe(0);
    const out = r.json();
    expect(out.state).toBe("latent");
    expect(out.type).toBe("image");
    expect(out.duplicate).toBe(false);
    expect(out.path).toMatch(/\/frames\/\d{4}-\d{2}-\d{2}-dusk-grain\.md$/);
    const { fm, body } = readFrame(`${out.id}.md`);
    expect(validateFrame(fm)).toEqual([]);
    expect(fm.title).toBe("dusk grain");
    expect(fm.title_by).toBe("auto");
    expect(fm.captured_via).toBe("cli");
    expect(fm.enrich).toEqual({ version: 1, done: false, stages: {} });
    expect(body).toBe("# dusk grain\n");
    const copy = join(sb.home, fm.assets.original);
    expect(readFileSync(copy).equals(readFileSync(fixture("dusk-grain.png")))).toBe(true);
    expect(readFileSync(fixture("dusk-grain.png")).length).toBeGreaterThan(0);
  });

  test("human output is the kept line", async () => {
    const r = await taste(sb, ["add", fixture("cool-clean.png")]);
    expect(r.stdout).toMatch(/^kept · fresh {2}\d{4}-\d{2}-\d{2}-cool-clean {2}\/.*\/frames\/.*cool-clean\.md\n$/);
  });

  test("a leading-dash filename works after --", async () => {
    const r = await taste(sb, ["add", "--json", "--", "-dash.png"], { cwd: IMAGES });
    expect(r.code).toBe(0);
    expect(r.json().type).toBe("image");
    expect(r.json().title).toBe("dash");
  });

  test("stdin text becomes a text frame with the text in the body", async () => {
    const r = await taste(sb, ["add", "-", "--json"], { stdin: "warm dusk menu idea\nsecond line" });
    expect(r.json().type).toBe("text");
    const { fm, body } = readFrame(`${r.json().id}.md`);
    expect(fm.title).toBe("warm dusk menu idea");
    expect(fm.assets).toBeUndefined();
    expect(body).toContain("second line");
  });

  test("--text with --title, --note and --for stores owner values", async () => {
    const r = await taste(sb, ["add", "--text", "grainy dusk menu", "--title", "dusk note", "--note", "for the game", "--for", "fox", "--via", "mcp", "--json"]);
    const { fm } = readFrame(`${r.json().id}.md`);
    expect(fm.title).toBe("dusk note");
    expect(fm.title_by).toBe("owner");
    expect(fm.note).toBe("for the game");
    expect(fm.for).toBe("fox");
    expect(fm.captured_via).toBe("mcp");
  });

  test("a URL is kept as a pointer, not fetched", async () => {
    const r = await taste(sb, ["add", "https://www.example.com/work/dusk-poster?x=1#top", "--json"]);
    const { fm } = readFrame(`${r.json().id}.md`);
    expect(fm.type).toBe("page");
    expect(fm.source.url).toBe("https://www.example.com/work/dusk-poster?x=1");
    expect(fm.title).toBe("example.com/work/dusk-poster");
    const v = await taste(sb, ["add", "https://youtu.be/abc", "--json"]);
    expect(v.json().type).toBe("video");
  });

  test("identical bytes within 5 minutes are one frame", async () => {
    const a = await taste(sb, ["add", fixture("dusk-grain.png"), "--json"]);
    const b = await taste(sb, ["add", fixture("dusk-grain.png"), "--json"]);
    expect(b.json().duplicate).toBe(true);
    expect(b.json().uid).toBe(a.json().uid);
    expect(frameFiles(sb).length).toBe(1);
    const c = await taste(sb, ["add", fixture("dusk-grain-small.png"), "--json"]);
    expect(c.json().duplicate).toBe(false);
    expect(frameFiles(sb).length).toBe(2);
  });

  test("the capture lock lives in the state folder and is released", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    expect(readdirSync(join(sb.state, "locks"))).toEqual([]);
  });

  test("8 simultaneous captures of one new file make exactly one frame", async () => {
    const startAt = Date.now() + 1500;
    const racers = Array.from({ length: 8 }, () =>
      Bun.spawn([process.execPath, join(ROOT, "tests", "e2e", "helpers", "ingest-racer.ts"), String(startAt), fixture("dusk-grain-small.png")], { cwd: ROOT, env: { ...process.env, ...sb.env }, stdout: "pipe", stderr: "pipe" }),
    );
    const results = await Promise.all(racers.map(async (p) => ({ code: await p.exited, out: await new Response(p.stdout).text() })));
    expect(results.map((r) => r.code)).toEqual(Array(8).fill(0));
    const outs = results.map((r) => JSON.parse(r.out) as { uid: string; duplicate: boolean });
    expect(frameFiles(sb).length).toBe(1);
    expect(outs.filter((o) => !o.duplicate).length).toBe(1);
    expect(new Set(outs.map((o) => o.uid)).size).toBe(1);
  }, 30_000);

  test("8 simultaneous `taste add` of one new file make exactly one frame", async () => {
    const runs = await Promise.all(Array.from({ length: 8 }, () => taste(sb, ["add", fixture("night.png"), "--json"])));
    expect(runs.map((r) => r.code)).toEqual(Array(8).fill(0));
    expect(frameFiles(sb).length).toBe(1);
    expect(runs.filter((r) => !r.json().duplicate).length).toBe(1);
  }, 30_000);

  test("the same URL (fragment ignored) and the same text are duplicates too", async () => {
    const a = await taste(sb, ["add", "https://example.com/a#one", "--json"]);
    const b = await taste(sb, ["add", "https://example.com/a#two", "--json"]);
    expect(b.json().duplicate).toBe(true);
    expect(b.json().uid).toBe(a.json().uid);
    const t1 = await taste(sb, ["add", "--text", "same words", "--json"]);
    const t2 = await taste(sb, ["add", "--text", "same words", "--json"]);
    expect(t2.json().duplicate).toBe(true);
    expect(t2.json().uid).toBe(t1.json().uid);
  });

  test("a duplicate older than 5 minutes is a new frame", () => {
    const paths = { library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs };
    const t0 = new Date(2026, 9, 1, 10, 0, 0);
    const first = ingest(paths, { kind: "text", text: "old idea" }, { now: t0 });
    const soon = ingest(paths, { kind: "text", text: "old idea" }, { now: new Date(t0.getTime() + 4 * 60_000) });
    const late = ingest(paths, { kind: "text", text: "old idea" }, { now: new Date(t0.getTime() + 6 * 60_000) });
    expect(soon.duplicate).toBe(true);
    expect(late.duplicate).toBe(false);
    expect(late.id).toBe(`${first.id}-2`);
  });

  test("two different captures with the same title get -2", async () => {
    const a = await taste(sb, ["add", "--text", "one", "--title", "fox", "--json"]);
    const b = await taste(sb, ["add", "--text", "two", "--title", "fox", "--json"]);
    expect(b.json().id).toBe(`${a.json().id}-2`);
  });

  test("never prompts and has no count limit (DR-35)", () => {
    const paths = { library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs };
    for (let i = 0; i < 400; i++) ingest(paths, { kind: "text", text: `idea number ${i}` });
    expect(frameFiles(sb).length).toBe(400);
  });

  test("errors use the documented exit codes", async () => {
    expect((await taste(sb, ["add", "/nonexistent/file.png"])).code).toBe(3);
    expect((await taste(sb, ["add"])).code).toBe(2);
    expect((await taste(sb, ["add", "--text", "   "])).code).toBe(2);
    expect((await taste(sb, ["add", fixture("night.png"), "--via", "pigeon"])).code).toBe(2);
    expect((await taste(sb, ["add", IMAGES])).code).toBe(2);
    expect((await taste(sb, ["add", "ftp://example.com/x"])).code).toBe(3);
    const mixed = await taste(sb, ["add", fixture("night.png"), "/nonexistent/x.png"]);
    expect(mixed.code).toBe(10);
    expect(mixed.stderr).toContain("not kept");
    expect(frameFiles(sb).length).toBe(1);
  });

  test("an empty file is still kept and no temp files are left in frames/", async () => {
    const src = join(sb.root, "empty.bin");
    writeFileSync(src, "");
    const r = await taste(sb, ["add", src, "--json"]);
    expect(r.code).toBe(0);
    expect(existsSync(join(sb.home, "assets", r.json().id, "original.bin"))).toBe(true);
    expect(frameFiles(sb).filter((f) => f.startsWith("."))).toEqual([]);
  });
});

describe("ingest helpers", () => {
  test("types by extension and by screenshot name", () => {
    expect(typeForFile("a.PNG", "cli")).toBe("image");
    expect(typeForFile("a.png", "hotkey")).toBe("screenshot");
    expect(typeForFile("Screenshot 2026-10-01 at 10.00.00.png", "cli")).toBe("screenshot");
    expect(typeForFile("clip.mov", "cli")).toBe("video");
    expect(typeForFile("v.m4a", "cli")).toBe("audio");
    expect(typeForFile("notes.pdf", "cli")).toBe("file");
  });

  test("titles", () => {
    expect(titleFromFilename("/x/Cosmos iOS 1.png")).toBe("Cosmos iOS 1");
    expect(titleFromFilename("/x/pool-guide_1-iphone.png")).toBe("pool guide 1 iphone");
    expect(titleFromText("\n\n  First   line here\nsecond")).toBe("First line here");
    expect(titleFromText("word ".repeat(40)).length).toBeLessThanOrEqual(60);
    expect(titleFromUrl("https://www.example.com/")).toBe("example.com");
  });

  test("magic bytes", () => {
    expect(sniffImageExt(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]))).toBe("png");
    expect(sniffImageExt(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(sniffImageExt(new TextEncoder().encode("hello"))).toBeNull();
  });
});
