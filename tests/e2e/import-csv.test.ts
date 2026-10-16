// @dr DR-12, DR-13, DR-35
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { FIXTURES } from "../helpers.ts";
import { withVision } from "../enrich-helpers.ts";

setDefaultTimeout(60_000);

let sb: Sandbox;
let scratch: string;
beforeEach(() => {
  sb = sandbox();
  scratch = mkdtempSync(join(tmpdir(), "lw-csv-"));
});
afterEach(() => {
  sb.cleanup();
  rmSync(scratch, { recursive: true, force: true });
});

const RAINDROP = join(FIXTURES, "import", "raindrop.csv");
const POCKET = join(FIXTURES, "import", "pocket.csv");
const DENY = { ...withVision, TASTE_NET: "deny" };
const run = (file: string, from: string, extra: string[] = [], env: Record<string, string> = DENY) => taste(sb, ["import", file, "--from", from, "--json", ...extra], { env });
const list = async () => (await taste(sb, ["list", "--json", "--limit", "100"])).json().items as any[];

describe("Raindrop CSV", () => {
  test("five rows become five frames, each developed with the network denied", async () => {
    const r = await run(RAINDROP, "raindrop-csv");
    expect(r.code).toBe(0);
    const j = r.json();
    expect(j.imported).toBe(5);
    expect(j.enriched).toBe(5);
    const items = await list();
    expect(items.filter((i) => i.enrich.stages.meta === "skip:net-denied")).toHaveLength(5);
    expect((await taste(sb, ["stats", "--json"])).json().net_calls_total).toBe(0);
  });

  test("titles, notes, owner tags, capture dates and the folder arrive as the export had them", async () => {
    await run(RAINDROP, "raindrop-csv");
    const byTitle = Object.fromEntries((await list()).map((i) => [i.title, i]));
    const cosmos = byTitle["Cosmos, the quiet one"];
    expect(cosmos.type).toBe("page");
    expect(cosmos.captured_via).toBe("import");
    expect(cosmos.tags_owner).toEqual(["moodboard", "white ground"]);
    expect(cosmos.source.url).toBe("https://example.com/cosmos");
    expect(cosmos.source.context).toBe("Raindrop: Inspiration/Apps");
    expect(cosmos.captured_at.startsWith("2025-11-03T09:12:55")).toBe(true);
    expect(cosmos.note).toBe("Quiet white ground, imagery doing the talking.\nOne bold grotesque wordmark.");
    expect(byTitle['The "Little" Fox Tips'].captured_at.startsWith("2025-11-05T")).toBe(true);
    expect(byTitle["Anchor"].tags_owner).toEqual(["avoid"]);
    expect(byTitle["Volcán de Fuego wallpaper"].tags_owner ?? []).toEqual([]);
  });

  test("they are findable by the note and by the tag", async () => {
    await run(RAINDROP, "raindrop-csv");
    expect((await taste(sb, ["search", "grotesque wordmark", "--json"], { env: withVision })).json().results[0].title).toBe("Cosmos, the quiet one");
    expect((await taste(sb, ["search", "dusty rose", "--json"], { env: withVision })).json().results[0].title).toBe("PANTONE Studio");
  });

  test("running the same export again keeps nothing new, even after the five minute capture window", async () => {
    await run(RAINDROP, "raindrop-csv");
    writeFileSync(join(sb.state, "recent-captures.json"), "[]");
    const again = (await run(RAINDROP, "raindrop-csv")).json();
    expect(again).toMatchObject({ imported: 0, duplicates: 5 });
    expect(await list()).toHaveLength(5);
  });

  test("--dry-run writes nothing, --no-enrich leaves the frames to the daemon", async () => {
    const dry = (await run(RAINDROP, "raindrop-csv", ["--dry-run"])).json();
    expect(dry).toMatchObject({ imported: 5, dry_run: true });
    expect(await list()).toHaveLength(0);
    const lazy = (await run(RAINDROP, "raindrop-csv", ["--no-enrich"])).json();
    expect(lazy).toMatchObject({ imported: 5, enriched: 0 });
    expect((await list()).every((i) => i.state === "latent")).toBe(true);
  });

  test("bad rows are skipped and named, long tag lists are cut at seven, a tag of four words is left out", async () => {
    const file = join(scratch, "odd.csv");
    writeFileSync(
      file,
      [
        "url,title,note,tags,created",
        "https://example.com/many,Many tags,,\"a, b, c, d, e, f, g, h, i\",2025-01-01T00:00:00Z",
        "https://example.com/long,Long tag,,\"one two three four, fine\",2025-01-02T00:00:00Z",
        "not a url,Bad row,,,",
        ",Empty,,,",
        "ftp://example.com/file,Wrong scheme,,,",
        "",
      ].join("\n"),
    );
    const r = await run(file, "raindrop-csv");
    expect(r.code).toBe(0);
    const j = r.json();
    expect(j).toMatchObject({ imported: 2, skipped: 3, tags_skipped: 3 });
    expect(j.items.filter((i: any) => i.status === "skipped").map((i: any) => i.file)).toEqual(["not a url", "row 5", "ftp://example.com/file"]);
    const byTitle = Object.fromEntries((await list()).map((i) => [i.title, i]));
    expect(byTitle["Many tags"].tags_owner).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    expect(byTitle["Long tag"].tags_owner).toEqual(["fine"]);
  });

  test("a CSV that is not a Raindrop export exits 2 and writes nothing", async () => {
    const file = join(scratch, "other.csv");
    writeFileSync(file, "name,link\nx,y\n");
    const r = await run(file, "raindrop-csv");
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("no url column");
    expect(await list()).toHaveLength(0);
  });

  test("an import of more than twenty is kept at once and left for the daemon to develop", async () => {
    const lines = ["url,title"];
    for (let i = 0; i < 21; i++) lines.push(`https://example.com/p${i},Page ${i}`);
    const file = join(scratch, "big.csv");
    writeFileSync(file, lines.join("\n") + "\n");
    const r = await taste(sb, ["import", file, "--from", "raindrop-csv"], { env: DENY });
    expect(r.stdout).toContain("imported 21");
    expect(r.stdout).toContain("21 frame(s) are waiting to be developed");
    expect((await list()).every((i) => i.state === "latent")).toBe(true);
  });

  test("the plain text report says what happened and what is left", async () => {
    const r = await taste(sb, ["import", RAINDROP, "--from", "raindrop-csv", "--no-enrich"], { env: DENY });
    expect(r.stdout).toContain("imported 5, duplicates 0, skipped 0, errors 0");
    expect(r.stdout).toContain("5 frame(s) are waiting to be developed");
  });
});

describe("Pocket CSV", () => {
  test("five rows become five frames with pipe separated tags and the Pocket save date", async () => {
    const r = await run(POCKET, "pocket-csv");
    expect(r.code).toBe(0);
    expect(r.json().imported).toBe(5);
    const byTitle = Object.fromEntries((await list()).map((i) => [i.title, i]));
    const hoarder = byTitle["Hoarder App, a bookmark everything app"];
    expect(hoarder.tags_owner).toEqual(["tools", "self hosted"]);
    expect(hoarder.captured_at.startsWith("2025-10-09T")).toBe(true);
    expect(hoarder.source.context).toBe("Pocket");
    expect(hoarder.enrich.stages.meta).toBe("skip:net-denied");
    expect(byTitle["Poster typography"].tags_owner ?? []).toEqual([]);
  });

  test("a folder of Pocket files (the export is mailed as several CSVs) is read in name order and repeats across files are duplicates", async () => {
    const dir = join(scratch, "pocket");
    mkdirSync(dir);
    const text = readFileSync(POCKET, "utf8");
    writeFileSync(join(dir, "part_000000.csv"), text);
    writeFileSync(join(dir, "part_000001.csv"), text.replace("https://example.com/hoarder", "https://example.com/hoarder-2").replace("The Quiet Web", "The Quiet Web again"));
    writeFileSync(join(dir, "notes.txt"), "ignored");
    const r = (await run(dir, "pocket-csv", ["--no-enrich"])).json();
    expect(r).toMatchObject({ imported: 6, duplicates: 4, files: 2 });
    const noCsv = join(scratch, "empty");
    mkdirSync(noCsv);
    const e = await run(noCsv, "pocket-csv");
    expect(e.code).toBe(3);
    expect(e.stderr).toContain("unzip");
  });
});
