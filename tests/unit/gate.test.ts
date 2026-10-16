// @dr DR-27
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gate, ownWords } from "../../src/digest/gate.ts";
import { GATE_TERMS, STRONG_TERMS, WEAK_TERMS } from "../../src/digest/lexicon.ts";

const labelled = readFileSync(join(import.meta.dir, "..", "fixtures", "prompts.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l) as { prompt: string; design: boolean });

describe("design gate on the labelled prompts", () => {
  test("60 prompts, half of them design work", () => {
    expect(labelled).toHaveLength(60);
    expect(labelled.filter((p) => p.design)).toHaveLength(30);
  });

  test("recall >= 0.95 and false positives <= 0.15", () => {
    const design = labelled.filter((p) => p.design);
    const other = labelled.filter((p) => !p.design);
    const recall = design.filter((p) => gate(p.prompt).fires).length / design.length;
    const fpr = other.filter((p) => gate(p.prompt).fires).length / other.length;
    console.log(`gate recall=${recall.toFixed(3)} fpr=${fpr.toFixed(3)}`);
    expect(recall).toBeGreaterThanOrEqual(0.95);
    expect(fpr).toBeLessThanOrEqual(0.15);
  });
});

describe("what fires", () => {
  test("a strong design word fires on its own, as a whole word, in any case and either number", () => {
    for (const p of ["Design a hero", "new logos for the brand", "tweak the CSS", "a dashboard with cards", "write a tagline", "update the colours", "COLORS please", "ask the designer", "redesigning it"]) {
      expect(gate(p).fires).toBe(true);
    }
    for (const p of ["undesigned", "the logoff screen", "uix", "fix the failing sql migration"]) expect(gate(p).fires).toBe(false);
  });

  test("a weak word alone does not fire, two different ones do, and the same one twice does not", () => {
    for (const w of ["page", "type", "image", "copy", "cover", "card", "screen", "component", "style", "look", "feel", "button"]) {
      expect(gate(`something about the ${w} please`).fires).toBe(false);
    }
    expect(gate("the card on the page").fires).toBe(true);
    expect(gate("a page, another page, more pages").fires).toBe(false);
    expect(gate("the look and the looks of it").fires).toBe(false);
  });

  test("phrases settle it: make it look, look and feel, cover art, dark mode", () => {
    for (const p of ["make it look better", "I want the look and feel to be calmer", "cover art for the single", "add a dark mode", "generate an image of a tiny house", "make the list look cleaner"]) {
      expect(gate(p).fires).toBe(true);
    }
    for (const p of ["take a look at the stack trace", "look into why it fails", "feel free to push", "build a docker image"]) expect(gate(p).fires).toBe(false);
  });

  test("design as an engineering word does not fire: system design, database design, design doc", () => {
    for (const p of ["system design for a queue", "design the database schema", "write a design doc for the daemon", "design a new api for sheets", "it works by design"]) {
      expect(gate(p).fires).toBe(false);
    }
    expect(gate("design the database schema and a logo for it").fires).toBe(true);
  });

  test("#taste forces it, #notaste wins", () => {
    expect(gate("fix the sql #taste")).toEqual({ fires: true, reason: "forced" });
    expect(gate("design a poster #notaste")).toEqual({ fires: false, reason: "suppressed" });
    expect(gate("#tastefully done").fires).toBe(false);
  });

  test("code fences, inline code, links, paths, pasted blocks and attachment markers do not count", () => {
    expect(gate("fix this:\n```css\n.card { color: red }\n```\nthanks").fires).toBe(false);
    expect(gate("```\n#taste\n```").fires).toBe(false);
    expect(gate("fix this ```css\n.card {").fires).toBe(false);
    expect(gate("see ```x``` then design it").fires).toBe(true);
    expect(gate("run `design --build` and report").fires).toBe(false);
    expect(gate("read https://example.com/design/logo and summarise").fires).toBe(false);
    expect(gate("open ~/Documents/design-inspirations/logo.png").fires).toBe(false);
    expect(gate('summarise <pasted_content id="1">design the logo and poster</pasted_content> briefly').fires).toBe(false);
    expect(gate("[Image #3] what is this error").fires).toBe(false);
    expect(ownWords("a `b` [Image #1] https://x.y/z /p/q r")).not.toMatch(/Image|https|\/p\/q|`b`/);
  });

  test("a pasted screenshot plus a look or layout word is a design prompt", () => {
    expect(gate("[Image #7] this is how it looks").fires).toBe(true);
    expect(gate("[Image #2] why does this fail").fires).toBe(false);
  });

  test("empty and odd input never throws", () => {
    for (const p of ["", " ", "\n\n", "💥", "a".repeat(100_000), "#", "```"]) expect(() => gate(p)).not.toThrow();
  });

  test("the lexicon keeps the PRD list and its plurals", () => {
    for (const w of ["design", "ui", "ux", "layout", "landing", "page", "screen", "component", "style", "css", "theme", "palette", "colour", "color", "font", "typography", "type", "logo", "wordmark", "icon", "brand", "poster", "mockup", "wireframe", "figma", "hero", "card", "animation", "motion", "illustration", "image", "visual", "aesthetic", "look", "feel", "vibe", "moodboard", "copy", "headline", "tagline", "onboarding", "dashboard", "cover", "thumbnail", "banner"]) {
      expect(GATE_TERMS.has(w)).toBe(true);
      expect(STRONG_TERMS.has(w) !== WEAK_TERMS.has(w)).toBe(true);
    }
    expect(GATE_TERMS.has("heroes")).toBe(true);
    expect(GATE_TERMS.has("wireframes")).toBe(true);
  });
});
