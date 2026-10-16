// @dr DR-11, DR-20
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, frameFiles, IMAGES, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

async function addAllPngs() {
  for (const f of readdirSync(IMAGES).filter((n) => n.endsWith(".png")).sort()) await taste(sb, ["add", join(IMAGES, f)]);
}

const uids = (r: { json: () => any }) => r.json().results.map((x: { uid: string }) => x.uid);

describe("taste reindex", () => {
  test("rebuilding the cache from files gives the same frames and the same search order", async () => {
    await addAllPngs();
    const before = uids(await taste(sb, ["search", "dusk", "--json"]));
    expect(before.length).toBeGreaterThan(0);

    rmSync(sb.cache, { recursive: true, force: true });
    const r = await taste(sb, ["reindex", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().frames).toBe(frameFiles(sb).length);
    expect(r.json().indexed).toBe(frameFiles(sb).length);
    expect(uids(await taste(sb, ["search", "dusk", "--json"]))).toEqual(before);
  });

  test("the cache and state never live inside the library", async () => {
    await addAllPngs();
    await taste(sb, ["reindex"]);
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    expect(walk(sb.home).filter((f) => /sqlite|\.json$/.test(f))).toEqual([]);
    expect(existsSync(join(sb.cache, "index.sqlite"))).toBe(true);
  });

  test("--full deletes and rebuilds", async () => {
    await addAllPngs();
    await taste(sb, ["reindex"]);
    const r = await taste(sb, ["reindex", "--full", "--json"]);
    expect(r.json().indexed).toBe(r.json().frames);
  });

  test("a second reindex reads nothing", async () => {
    await addAllPngs();
    await taste(sb, ["reindex"]);
    const r = await taste(sb, ["reindex", "--json"]);
    expect(r.json().indexed).toBe(0);
    expect(r.json().removed).toBe(0);
  });

  test("edits and deletions made outside Lightwell show up without a reindex", async () => {
    const a = (await taste(sb, ["add", "--text", "alpha", "--title", "first", "--json"])).json();
    await taste(sb, ["reindex"]);
    writeFileSync(a.path, readFileSync(a.path, "utf8").replace('title: "first"', 'title: "zebra crossing"'));
    expect((await taste(sb, ["search", "zebra", "--json"])).json().results.map((x: any) => x.title)).toEqual(["zebra crossing"]);
    rmSync(a.path);
    expect((await taste(sb, ["search", "zebra", "--json"])).json().results).toEqual([]);
    expect((await taste(sb, ["list", "--json"])).json().items).toEqual([]);
  });

  test("a broken frame is reported, skipped and does not stop the rest", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    await taste(sb, ["add", fixture("vivid.png")]);
    const bad = join(sb.home, "frames", "broken.md");
    writeFileSync(bad, "---\nlightwell: x\n---\n");
    const r = await taste(sb, ["reindex", "--json"]);
    expect(r.code).toBe(10);
    expect(r.json().frames).toBe(2);
    expect(r.json().invalid).toBe(1);
    expect(r.json().invalid_files[0].file).toBe("frames/broken.md");
    expect(r.json().invalid_files[0].message).toContain("uid: required");
  });

  test("an unreadable cache file is replaced, not an error", async () => {
    await taste(sb, ["add", "--text", "survives", "--title", "survivor"]);
    writeFileSync(join(sb.cache, "index.sqlite"), "this is not a database");
    rmSync(join(sb.cache, "index.sqlite-wal"), { force: true });
    const r = await taste(sb, ["search", "survivor", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().results.length).toBe(1);
  });

  test("add creates the cache file in the cache directory", async () => {
    const r = await taste(sb, ["add", "--text", "x", "--json"]);
    expect(statSync(join(sb.cache, "index.sqlite")).size).toBeGreaterThan(0);
    expect(r.code).toBe(0);
  });
});

describe("list and get", () => {
  test("list is newest first, filters work and pages with a cursor", async () => {
    for (const t of ["one", "two", "three"]) await taste(sb, ["add", "--text", t, "--title", t]);
    await taste(sb, ["add", fixture("night.png")]);
    const all = (await taste(sb, ["list", "--json"])).json();
    expect(all.items.length).toBe(4);
    expect(all.next).toBeNull();
    expect((await taste(sb, ["list", "--type", "text", "--json"])).json().items.length).toBe(3);
    expect((await taste(sb, ["list", "--state", "failed", "--json"])).json().items).toEqual([]);
    expect((await taste(sb, ["list", "--ledge", "fresh", "--json"])).json().items.length).toBe(4);
    expect((await taste(sb, ["list", "--ledge", "deep", "--json"])).json().items.length).toBe(0);

    const p1 = (await taste(sb, ["list", "--limit", "3", "--json"])).json();
    expect(p1.items.length).toBe(3);
    expect(p1.next).not.toBeNull();
    const p2 = (await taste(sb, ["list", "--limit", "3", "--cursor", p1.next, "--json"])).json();
    expect(p2.items.length).toBe(1);
    expect(new Set([...p1.items, ...p2.items].map((i: any) => i.uid)).size).toBe(4);
    expect((await taste(sb, ["list", "--ledge", "nope"])).code).toBe(2);
  });

  test("get resolves uid, id and path, and prints the body", async () => {
    const a = (await taste(sb, ["add", "--text", "line one\nline two", "--title", "note a", "--json"])).json();
    for (const ref of [a.uid, a.id, a.path]) {
      const g = await taste(sb, ["get", ref, "--json"]);
      expect(g.code).toBe(0);
      expect(g.json().uid).toBe(a.uid);
      expect(g.json().id).toBe(a.id);
      expect(g.json().path).toBe(a.path);
    }
    const body = await taste(sb, ["get", a.uid, "--body"]);
    expect(body.stdout).toContain("# note a");
    expect(body.stdout).toContain("line two");
    expect((await taste(sb, ["get", "01ARZ3NDEKTSV4RRFFQ69G5FAV"])).code).toBe(3);
    expect((await taste(sb, ["get", "nope"])).code).toBe(3);
    expect((await taste(sb, ["get"])).code).toBe(2);
  });
});
