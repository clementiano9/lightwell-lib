// @dr DR-31, DR-32
import { describe, expect, test } from "bun:test";
import { MD_MARKERS, TOML_MARKERS, applyBlock, renderAgentsBlock, stripBlock } from "../../src/install/agents-md.ts";
import { mulberry32 } from "../helpers.ts";

const BLOCK = renderAgentsBlock("/Users/me/Taste");
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("agents block text", () => {
  test("PRD 5.18 verbatim, with {lib} replaced everywhere", () => {
    expect(BLOCK.startsWith("<!-- lightwell:start v1 (managed by `taste install agents-md`; edits inside are replaced) -->\n## Lightwell taste library\n")).toBe(true);
    expect(BLOCK.endsWith("<!-- lightwell:end -->\n")).toBe(true);
    expect(BLOCK).not.toContain("{lib}");
    expect(count(BLOCK, "/Users/me/Taste")).toBe(5);
    expect(BLOCK).toContain('`rg -il "<mood or colour word>" /Users/me/Taste/frames`');
    expect(BLOCK).toContain("Style tokens: /Users/me/Taste/PATCH.md. Index: /Users/me/Taste/INDEX.md.");
  });

  test("a library path with $ & or \\ is written as it is", () => {
    const odd = renderAgentsBlock("/Users/a$&b\\c/Taste");
    expect(odd).toContain("at /Users/a$&b\\c/Taste.");
  });
});

describe("applyBlock and stripBlock", () => {
  const originals = ["", "x", "x\n", "x\n\n", "x\r\n", "# Notes\n\nSome text.\n", "# Notes\n\nSome text.\n\n", "no trailing newline", "a\n\n\nb\n"];

  test("apply then strip with the recorded separator gives back the original bytes", () => {
    for (const original of originals) {
      for (const m of [MD_MARKERS, TOML_MARKERS]) {
        const block = m === MD_MARKERS ? BLOCK : "# lightwell:start v1\n[mcp_servers.lightwell]\n# lightwell:end\n";
        const r = applyBlock(original, block, m);
        expect(count(r.text, m === MD_MARKERS ? "lightwell:start" : "# lightwell:start")).toBe(1);
        expect(stripBlock(r.text, m, r.added)).toBe(original);
      }
    }
  });

  test("a missing file becomes the block alone and strips to an empty string", () => {
    const r = applyBlock(null, BLOCK, MD_MARKERS);
    expect(r.text).toBe(BLOCK);
    expect(stripBlock(r.text, MD_MARKERS, r.added)).toBe("");
  });

  test("applying twice changes nothing", () => {
    for (const original of originals) {
      const once = applyBlock(original, BLOCK, MD_MARKERS).text;
      expect(applyBlock(once, BLOCK, MD_MARKERS).text).toBe(once);
    }
  });

  test("text above and below the block survives a replacement and a removal", () => {
    const withBlock = `# Top\n\n${BLOCK}\n## Bottom\ntext\n`;
    const next = applyBlock(withBlock, renderAgentsBlock("/elsewhere/Taste"), MD_MARKERS).text;
    expect(next.startsWith("# Top\n\n")).toBe(true);
    expect(next.endsWith("\n## Bottom\ntext\n")).toBe(true);
    expect(next).toContain("/elsewhere/Taste");
    expect(next).not.toContain("/Users/me/Taste");
    expect(stripBlock(next, MD_MARKERS, undefined)).toBe("# Top\n\n## Bottom\ntext\n");
  });

  test("edits made inside the block are replaced", () => {
    const edited = BLOCK.replace("## Lightwell taste library", "## Lightwell taste library\nMY OWN LINE");
    const fixed = applyBlock(`intro\n\n${edited}`, BLOCK, MD_MARKERS).text;
    expect(fixed).not.toContain("MY OWN LINE");
    expect(count(fixed, "lightwell:start")).toBe(1);
  });

  test("duplicate blocks collapse into one, in the place of the first", () => {
    const text = `a\n\n${BLOCK}\nmiddle\n\n${BLOCK}\nend\n`;
    const r = applyBlock(text, BLOCK, MD_MARKERS).text;
    expect(count(r, "lightwell:start")).toBe(1);
    expect(r).toContain("middle");
    expect(r).toContain("end");
    expect(stripBlock(text, MD_MARKERS, undefined)).not.toContain("lightwell");
  });

  test("CRLF files keep working", () => {
    const crlf = "# Notes\r\n\r\ntext\r\n";
    const r = applyBlock(crlf, BLOCK.replace(/\n/g, "\r\n"), MD_MARKERS);
    expect(stripBlock(r.text, MD_MARKERS, r.added)).toBe(crlf);
  });

  test("a start marker without an end marker is refused", () => {
    expect(() => applyBlock("a\n<!-- lightwell:start v1 -->\nno end\n", BLOCK, MD_MARKERS, "AGENTS.md")).toThrow(/without a lightwell:end/);
    expect(() => stripBlock("a\n# lightwell:start\nx\n", TOML_MARKERS, undefined, "config.toml")).toThrow(/config\.toml has a lightwell:start marker/);
  });

  test("random surroundings round-trip (seeded)", () => {
    const rnd = mulberry32(31);
    const pieces = ["", "\n", "\n\n", "text", "# H\n", "- a\n- b\n", "  indented\n", "\r\n", "last line"];
    for (let i = 0; i < 300; i++) {
      const original = Array.from({ length: Math.floor(rnd() * 5) }, () => pieces[Math.floor(rnd() * pieces.length)]).join("");
      const r = applyBlock(original, BLOCK, MD_MARKERS);
      expect(stripBlock(r.text, MD_MARKERS, r.added)).toBe(original);
    }
  });
});
