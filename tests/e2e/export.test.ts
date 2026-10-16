// @dr DR-12, DR-10
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, ROOT, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const sha = (f: string) => new Bun.CryptoHasher("sha256").update(readFileSync(f)).digest("hex");
const zipList = (zip: string) => Bun.spawnSync(["unzip", "-Z1", zip]).stdout.toString().trim().split("\n").filter((n) => !n.endsWith("/"));

async function seed() {
  const a = (await taste(sb, ["add", fixture("rose-flat.png"), "--json"])).json();
  const b = (await taste(sb, ["add", fixture("night.png"), "--json"])).json();
  const t = (await taste(sb, ["add", "--text", "just words", "--title", "words", "--json"])).json();
  await taste(sb, ["strip", a.uid, "+dusk"]);
  await taste(sb, ["strip", b.uid, "+quiet"]);
  return { a, b, t };
}

describe("taste export", () => {
  test("zip holds frames, assets, strips, README and a manifest with sha256 of every file", async () => {
    const { a } = await seed();
    const zip = join(sb.root, "out.zip");
    const r = await taste(sb, ["export", "--out", zip, "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ out: zip, scope: "library", frames: 3 });
    const names = zipList(zip);
    expect(names).toContain("manifest.json");
    expect(names).toContain(`frames/${a.id}.md`);
    expect(names).toContain(`assets/${a.id}/original.png`);
    expect(names).toContain("strips/dusk.md");
    expect(names).toContain("README.md");
    expect(names.some((n) => n.includes("__MACOSX") || n.endsWith("INDEX.md") || n.includes(".sqlite"))).toBe(false);

    const out = join(sb.root, "unzipped");
    mkdirSync(out);
    expect(Bun.spawnSync(["ditto", "-x", "-k", zip, out]).exitCode).toBe(0);
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
    expect(manifest.lightwell_export).toBe(1);
    expect(manifest.entries.length).toBe(names.length - 1);
    for (const e of manifest.entries) {
      expect(sha(join(out, e.path))).toBe(e.sha256);
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    const frame = manifest.entries.find((e: any) => e.path === `frames/${a.id}.md`);
    expect(frame.uid).toBe(a.uid);
    expect(sha(join(sb.home, "frames", `${a.id}.md`))).toBe(frame.sha256);
  });

  test("--strip exports only that strip's frames", async () => {
    const { a } = await seed();
    const zip = join(sb.root, "strip.zip");
    const r = await taste(sb, ["export", "--strip", "dusk", "--out", zip, "--json"]);
    expect(r.json()).toMatchObject({ scope: "strip:dusk", frames: 1 });
    const names = zipList(zip);
    expect(names.filter((n) => n.startsWith("frames/"))).toEqual([`frames/${a.id}.md`]);
    expect(names).toContain("strips/dusk.md");
    expect(names).not.toContain("strips/quiet.md");
    expect((await taste(sb, ["export", "--strip", "nope", "--out", join(sb.root, "n.zip")])).code).toBe(3);
  });

  test("refuses to overwrite and leaves no staging files behind", async () => {
    await seed();
    const zip = join(sb.root, "twice.zip");
    expect((await taste(sb, ["export", "--out", zip])).code).toBe(0);
    expect((await taste(sb, ["export", "--out", zip])).code).toBe(7);
    expect(existsSync(join(sb.cache, "tmp")) ? readdirSync(join(sb.cache, "tmp")) : []).toEqual([]);
  });

  test("an empty library exports an empty, valid zip", async () => {
    const zip = join(sb.root, "empty.zip");
    const r = await taste(sb, ["export", "--out", zip, "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().frames).toBe(0);
    expect(zipList(zip)).toContain("manifest.json");
  });

  test("--html is the static group page and needs a group (tests/e2e/export-html.test.ts covers the page)", async () => {
    expect((await taste(sb, ["export", "--html"])).code).toBe(2);
  });

  test("round trip: scripts/roundtrip.ts finds no difference", () => {
    const bin = process.env.TASTE_BIN ?? join(ROOT, "dist", "taste");
    if (!existsSync(bin)) Bun.spawnSync([join(ROOT, "scripts", "build.sh")]);
    const p = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "roundtrip.ts")], {
      env: { ...process.env, TASTE_BIN: bin },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(p.stdout.toString()).toMatch(/^roundtrip PASS frames=\d+ diff=0\n$/);
    expect(p.exitCode).toBe(0);
  });
});

describe("taste import --from folder", () => {
  function makeSource(): string {
    const src = join(sb.root, "source");
    mkdirSync(join(src, "nested", ".hiddendir"), { recursive: true });
    copyFileSync(fixture("dusk-grain.png"), join(src, "Cosmos iOS 1.png"));
    copyFileSync(fixture("cool-clean.png"), join(src, "Ünïcode name.png"));
    copyFileSync(fixture("rose-flat.png"), join(src, "nested", "PANTONE Studio.png"));
    copyFileSync(fixture("vivid.png"), join(src, "nested", ".hiddendir", "secret.png"));
    writeFileSync(join(src, ".DS_Store"), "junk");
    return src;
  }
  const hashes = (dir: string): Record<string, string> => {
    const out: Record<string, string> = {};
    const visit = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const f = join(d, e.name);
        if (e.isDirectory()) visit(f);
        else out[f] = sha(f);
      }
    };
    visit(dir);
    return out;
  };

  test("copies visible files, skips hidden ones, never touches the source", async () => {
    const src = makeSource();
    const before = hashes(src);
    const r = await taste(sb, ["import", src, "--from", "folder", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ imported: 3, skipped: 2, duplicates: 0, errors: 0, dry_run: false });
    expect(hashes(src)).toEqual(before);

    const list = (await taste(sb, ["list", "--json"])).json().items;
    expect(list.length).toBe(3);
    expect(list.every((i: any) => i.captured_via === "import")).toBe(true);
    expect(list.map((i: any) => i.title).sort()).toEqual(["Cosmos iOS 1", "PANTONE Studio", "Ünïcode name"]);
    for (const i of list) expect(sha(join(sb.home, i.assets.original))).toBe(before[Object.keys(before).find((k) => k.endsWith(i.title + ".png"))!]!);
  });

  test("captured_at is the file's modification time", async () => {
    const src = makeSource();
    const when = new Date(2025, 2, 4, 5, 6, 7);
    const { utimesSync } = await import("node:fs");
    utimesSync(join(src, "Cosmos iOS 1.png"), when, when);
    const r = await taste(sb, ["import", src, "--json"]);
    expect(r.code).toBe(0);
    const item = (await taste(sb, ["list", "--json"])).json().items.find((i: any) => i.title === "Cosmos iOS 1");
    expect(item.captured_at.startsWith("2025-03-04T05:06:07")).toBe(true);
    expect(item.id.startsWith("2025-03-04-")).toBe(true);
  });

  test("a note map adds notes, owner tags, context and titles by file name", async () => {
    const src = makeSource();
    const map = join(sb.root, "notes.json");
    writeFileSync(
      map,
      JSON.stringify({
        "Cosmos iOS 1.png": "Quiet white ground, one bold grotesque wordmark.",
        "PANTONE Studio.png": { note: "Large single-image cards.", tags: ["avoid", "Dusty Rose"], context: "saved from the app store", for: "fox" },
      }),
    );
    expect((await taste(sb, ["import", src, "--note-map", map])).code).toBe(0);
    const items = (await taste(sb, ["list", "--json"])).json().items;
    const cosmos = items.find((i: any) => i.title === "Cosmos iOS 1");
    const pantone = items.find((i: any) => i.title === "PANTONE Studio");
    expect(cosmos.note).toBe("Quiet white ground, one bold grotesque wordmark.");
    expect(pantone.tags_owner).toEqual(["avoid", "dusty rose"]);
    expect(pantone.source.context).toBe("saved from the app store");
    expect(pantone.for).toBe("fox");
    expect((await taste(sb, ["search", "grotesque", "--json"])).json().results[0].title).toBe("Cosmos iOS 1");
    expect((await taste(sb, ["import", src, "--note-map", "/nonexistent.json"])).code).toBe(2);
  });

  test("--dry-run writes nothing; a second run inside 5 minutes is all duplicates", async () => {
    const src = makeSource();
    const dry = await taste(sb, ["import", src, "--dry-run", "--json"]);
    expect(dry.json()).toMatchObject({ imported: 3, dry_run: true });
    expect(existsSync(join(sb.home, "frames")) ? readdirSync(join(sb.home, "frames")) : []).toEqual([]);
    await taste(sb, ["import", src]);
    const again = await taste(sb, ["import", src, "--json"]);
    expect(again.json()).toMatchObject({ imported: 0, duplicates: 3 });
  });

  test("a single file works, bad input has the documented exit codes", async () => {
    const src = makeSource();
    expect((await taste(sb, ["import", join(src, "Cosmos iOS 1.png"), "--json"])).json().imported).toBe(1);
    expect((await taste(sb, ["import", "/nonexistent-dir"])).code).toBe(3);
    expect((await taste(sb, ["import"])).code).toBe(2);
    expect((await taste(sb, ["import", src, "--from", "evernote"])).code).toBe(2);
    expect((await taste(sb, ["import", src, "--from", "raindrop-csv"])).code).toBe(3);
  });
});
