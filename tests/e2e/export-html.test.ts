// @dr DR-25
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

describe("static group page", () => {
  test("a page with the group's words, its frames and nothing that reaches the network", async () => {
    const a = (await taste(sb, ["add", fixture("dusk-grain.png"), "--title", "Dusk menu", "--json"])).json().uid;
    const t = await taste(sb, ["add", "--text", "grain over a warm gradient", "--title", "Warm line", "--json"]);
    await taste(sb, ["strip", a, "+dusk and grain"]);
    await taste(sb, ["strip", t.json().uid, "+dusk and grain"]);
    const out = join(sb.root, "page");
    const r = await taste(sb, ["export", "--strip", "dusk-and-grain", "--html", "--out", out, "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ strip: "dusk-and-grain", frames: 2 });
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(html).toContain("<h1>dusk and grain</h1>");
    expect(html).toContain("Dusk menu");
    expect(html).toContain("Warm line");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)="https?:\/\//i);
    expect(html).not.toMatch(/url\(["']?https?:/i);
  });

  test("titles that look like markup are text, not markup", async () => {
    const r = await taste(sb, ["add", "--text", "x", "--title", '<img src=x onerror=alert(1)> & "q"', "--json"]);
    await taste(sb, ["strip", r.json().uid, "+odd titles"]);
    const out = join(sb.root, "odd");
    expect((await taste(sb, ["export", "--strip", "odd-titles", "--html", "--out", out])).code).toBe(0);
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot;");
  });

  test("thumbnails are copied beside the page and the originals are not", async () => {
    const r = await taste(sb, ["add", fixture("dusk-grain.png"), "--json"]);
    const { id, uid } = r.json();
    mkdirSync(join(sb.home, "assets", id), { recursive: true });
    writeFileSync(join(sb.home, "assets", id, "thumb.jpg"), Buffer.from("not really a jpeg"));
    const file = join(sb.home, "frames", `${id}.md`);
    writeFileSync(file, readFileSync(file, "utf8").replace(/^assets: .*$/m, `assets: {original: assets/${id}/original.png, thumb: assets/${id}/thumb.jpg, extra: [], full_media: false}`));
    await taste(sb, ["strip", uid, "+pictures"]);
    const out = join(sb.root, "pics");
    expect((await taste(sb, ["export", "--strip", "pictures", "--html", "--out", out])).code).toBe(0);
    expect(readdirSync(join(out, "images"))).toEqual([`${id}.jpg`]);
    expect(readdirSync(out).sort()).not.toContain("original.png");
    expect(readFileSync(join(out, "index.html"), "utf8")).toContain(`src="images/${id}.jpg"`);
  });

  test("an existing folder with files in it is left alone, and the plain cases exit as documented", async () => {
    const r = await taste(sb, ["add", "--text", "a line", "--json"]);
    await taste(sb, ["strip", r.json().uid, "+lines"]);
    const out = join(sb.root, "taken");
    mkdirSync(out);
    writeFileSync(join(out, "mine.txt"), "mine");
    expect((await taste(sb, ["export", "--strip", "lines", "--html", "--out", out])).code).toBe(7);
    expect(readdirSync(out)).toEqual(["mine.txt"]);
    expect((await taste(sb, ["export", "--html"])).code).toBe(2);
    expect((await taste(sb, ["export", "--strip", "no-such-group", "--html", "--out", join(sb.root, "none")])).code).toBe(3);
    expect(existsSync(join(sb.root, "none"))).toBe(false);
  });
});
