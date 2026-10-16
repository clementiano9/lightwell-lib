// @dr DR-08
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const sipsInfo = (file: string): Record<string, string> => {
  const out = Bun.spawnSync(["sips", "-g", "pixelWidth", "-g", "pixelHeight", "-g", "space", file], { stdout: "pipe" }).stdout.toString();
  return Object.fromEntries([...out.matchAll(/^\s+(\w+): (.*)$/gm)].map((m) => [m[1]!, m[2]!]));
};

describe("capture confirmation contract", () => {
  test("an image capture returns the label, the fresh ledge and a small grey JPEG", async () => {
    const r = await taste(sb, ["add", fixture("dusk-grain.png"), "--json"]);
    expect(r.code).toBe(0);
    const { mark } = r.json();
    expect(mark.label).toBe("kept · fresh");
    expect(mark.ledge).toBe("fresh");
    expect(mark.thumb_data_url).toMatch(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/);
    expect(mark.thumb_data_url.length).toBeLessThan(33000);
    const file = join(sb.root, "mark.jpg");
    writeFileSync(file, Buffer.from(mark.thumb_data_url.split(",")[1], "base64"));
    const info = sipsInfo(file);
    expect(Math.max(Number(info.pixelWidth), Number(info.pixelHeight))).toBeLessThanOrEqual(96);
    expect(Number(info.pixelWidth)).toBeGreaterThan(0);
    expect(info.space).toBe("Gray");
  });

  test("captures without pixels get null, so the client draws the grey frame", async () => {
    const text = await taste(sb, ["add", "--text", "a line", "--json"]);
    expect(text.json().mark).toEqual({ label: "kept · fresh", ledge: "fresh", thumb_data_url: null });
    const url = await taste(sb, ["add", "https://example.com/a-page", "--json"]);
    expect(url.json().mark.thumb_data_url).toBeNull();
    writeFileSync(join(sb.root, "clip.mp4"), "not really a video");
    const video = await taste(sb, ["add", join(sb.root, "clip.mp4"), "--json"]);
    expect(video.json().type).toBe("video");
    expect(video.json().mark.thumb_data_url).toBeNull();
  });

  test("a file that is not really an image is still kept, with no thumbnail", async () => {
    writeFileSync(join(sb.root, "broken.png"), "this is not a png");
    const r = await taste(sb, ["add", join(sb.root, "broken.png"), "--json"]);
    expect(r.code).toBe(0);
    expect(r.json().mark.label).toBe("kept · fresh");
    expect(r.json().mark.thumb_data_url).toBeNull();
  });

  test("a duplicate says so", async () => {
    await taste(sb, ["add", fixture("night.png")]);
    const again = await taste(sb, ["add", fixture("night.png"), "--json"]);
    expect(again.json().duplicate).toBe(true);
    expect(again.json().mark.label).toBe("already kept");
  });

  test("several inputs each carry their own mark, and plain output stays one line per capture", async () => {
    const many = await taste(sb, ["add", fixture("vivid.png"), fixture("rose-flat.png"), "--json"]);
    const items = many.json().items as Array<{ mark: { thumb_data_url: string | null } }>;
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.mark.thumb_data_url?.startsWith("data:image/jpeg"))).toBe(true);
    const plain = await taste(sb, ["add", fixture("bright-muted.png")]);
    expect(plain.stdout).toMatch(/^kept · fresh {2}\S+ {2}\/\S+\n$/);
  });
});
