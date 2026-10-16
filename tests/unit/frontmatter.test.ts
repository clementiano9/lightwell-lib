// @dr DR-10
import { describe, expect, test } from "bun:test";
import { parseFrameText, serializeFrame } from "../../src/core/frame.ts";
import { FRAME_KEY_ORDER, validateFrame, type FM } from "../../src/core/schema.ts";
import { mulberry32 } from "../helpers.ts";

const WORDS = ["dusk", "warm", "grain", "Cosmos", "The Little Fox", "iPhone", "menu", "wordmark", "bold", "quiet", "poster", "game"];
const SPECIALS = [
  ": ", " #", "#", '"', "'", "[", "]", "{", "}", "|", "- ", "-", "- a", "?", "% x", "& y", "* z", "! w", "@ v", "`", ", ", "\\",
  "\t", "\n", "\r\n", "  ", " ", "😀", "👩🏽‍🎨", "é", "Volcán", "ü", "日本語", " ", " ", "\u0085", " ", "\u0000", "\u001f", "\u007f",
  "﻿", "true", "false", "null", "~", "on", "off", "yes", "no", "y", "n", "123", "1e3", "0x1F", "2026-07-02", "12:30", ".inf",
];

function rstr(r: () => number, allowEmpty = false): string {
  const n = 1 + Math.floor(r() * 5);
  let s = "";
  for (let i = 0; i < n; i++) {
    const pool = r() < 0.45 ? SPECIALS : WORDS;
    s += pool[Math.floor(r() * pool.length)]!;
    if (r() < 0.5) s += " ";
  }
  return allowEmpty || s !== "" ? s : "x";
}

function rlist(r: () => number, max: number, f: () => string): string[] {
  return Array.from({ length: Math.floor(r() * (max + 1)) }, f);
}

function hex(r: () => number): string {
  return "#" + Array.from({ length: 6 }, () => "0123456789abcdef"[Math.floor(r() * 16)]).join("");
}

function randomUnknown(r: () => number, depth = 0): unknown {
  const k = Math.floor(r() * (depth > 1 ? 4 : 7));
  switch (k) {
    case 0: return rstr(r);
    case 1: return Math.floor(r() * 1000) - 500;
    case 2: return r() < 0.5;
    case 3: return null;
    case 4: return rlist(r, 4, () => rstr(r));
    case 5: return { a: randomUnknown(r, depth + 1), [rstr(r)]: randomUnknown(r, depth + 1) };
    default: return Math.round(r() * 10000) / 100;
  }
}

function randomFrame(seed: number): { fm: FM; body: string } {
  const r = mulberry32(seed);
  const fm: FM = {
    lightwell: 1,
    uid: "01K6GZ4Q8V3M2N4P5R6S7T8V9W",
    title: rstr(r),
    title_by: r() < 0.5 ? "auto" : "owner",
    type: "screenshot",
    state: "fixed",
    captured_at: "2026-07-02T19:37:04+01:00",
    captured_via: "import",
    source: { url: r() < 0.5 ? null : "https://example.com/a?b=1#c", app: rstr(r), context: rstr(r) },
    note: rstr(r),
    for: rstr(r),
    assets: { original: "assets/2026-07-02-x/original.png", thumb: "assets/2026-07-02-x/thumb.jpg", extra: ["assets/2026-07-02-x/key-01.jpg"], full_media: false },
    palette: rlist(r, 6, () => hex(r)),
    palette_names: rlist(r, 6, () => rstr(r)),
    light: { temperature: Math.round(r() * 100) / 100, brightness: Math.round(r() * 100) / 100, grain: Math.round(r() * 100) / 100, saturation: 0.5 },
    mood: ["grainy", "dusk", rstr(r)],
    tags: rlist(r, 7, () => rstr(r)),
    tags_owner: rlist(r, 3, () => rstr(r)),
    tags_why: { [rstr(r)]: rstr(r), polygon: "vision label: polygon 0.71" },
    strips: ["dusk-and-grain"],
    summary: rstr(r),
    cloud: ["off", "on", "sent", "returned"][Math.floor(r() * 4)],
    enrich: { version: 1, done: true, stages: { meta: "ok", transcript: "skip:not-audio", ocr: "error:timeout" } },
    feedback: { used: Math.floor(r() * 5), not_this: 0, last: null },
    seen: { opened: 1, last_opened: "2026-10-01T09:12:00+01:00" },
    sweep: { last: null, decision: null },
  };
  const extra = Math.floor(r() * 4);
  for (let i = 0; i < extra; i++) fm[`x_${seed}_${i}`] = randomUnknown(r);
  const keys = Object.keys(fm);
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [keys[i], keys[j]] = [keys[j]!, keys[i]!];
  }
  const shuffled: FM = {};
  for (const k of keys) shuffled[k] = fm[k];
  const body = `# ${rstr(r)}\n\n## Text seen\n${rstr(r)}\n\n## My notes\n${rstr(r)}${r() < 0.5 ? "\n" : ""}`;
  return { fm: shuffled, body };
}

describe("round trip", () => {
  test("200 seeded frames serialize, parse and serialize byte-identical", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { fm, body } = randomFrame(seed);
      const text1 = serializeFrame(fm, body);
      const parsed = parseFrameText(text1);
      const text2 = serializeFrame(parsed.fm, parsed.body);
      expect(text2).toBe(text1);
      expect(parsed.body).toBe(body);
      for (const k of Object.keys(fm)) expect(parsed.fm[k]).toEqual(fm[k]);
    }
  });

  test("every hostile string survives in title, note, tag, mood, tags_why and unknown keys", () => {
    for (const s of SPECIALS.concat(["- starts with dash", "-", "a: b", "x #y", '"q"', "it's", "[a, b]", "{k: v}", "a | b", "  lead", "trail  ", ""])) {
      const fm: FM = {
        lightwell: 1,
        title: s,
        note: s,
        tags: [s, "plain"],
        mood: [s, "warm"],
        tags_why: { [s]: s },
        unknown_key: [s, { inner: s }],
      };
      const text = serializeFrame(fm, "# t\n");
      const back = parseFrameText(text);
      expect(back.fm.title).toBe(s);
      expect(back.fm.note).toBe(s);
      expect(back.fm.tags).toEqual([s, "plain"]);
      expect(back.fm.mood).toEqual([s, "warm"]);
      expect(back.fm.tags_why).toEqual({ [s]: s });
      expect(back.fm.unknown_key).toEqual([s, { inner: s }]);
      expect(serializeFrame(back.fm, back.body)).toBe(text);
    }
  });

  test("cloud is written plain as in the PRD and read back tolerantly", () => {
    const base = { lightwell: 1, uid: "01K6GZ4Q8V3M2N4P5R6S7T8V9W" };
    expect(serializeFrame({ ...base, cloud: "off" }, "")).toContain("\ncloud: off\n");
    expect(parseFrameText("---\ncloud: off\n---\n").fm.cloud).toBe("off");
    expect(parseFrameText("---\ncloud: on\n---\n").fm.cloud).toBe("on");
    expect(parseFrameText('---\ncloud: "sent"\n---\n').fm.cloud).toBe("sent");
  });

  test("floats under light keep two decimals", () => {
    const text = serializeFrame({ light: { temperature: 0.5, brightness: 0.38, grain: 0, saturation: 1 } }, "");
    expect(text).toContain("light: {temperature: 0.50, brightness: 0.38, grain: 0.00, saturation: 1.00}");
  });
});

// PRD 5.5 table order; tags_removed and strips_removed are the logged additions.
const PRD_ORDER = [
  "lightwell", "uid", "title", "title_by", "type", "state", "captured_at", "captured_via", "source", "note", "for", "assets",
  "palette", "palette_names", "light", "mood", "tags", "tags_owner", "tags_why", "strips", "summary", "cloud", "enrich",
  "feedback", "seen", "sweep",
];

describe("key order", () => {
  test("known keys follow PRD 5.5 and unknown keys come last in their own order", () => {
    const { fm } = randomFrame(7);
    const text = serializeFrame(fm, "# x\n");
    const keys = text
      .split("\n")
      .slice(1, text.split("\n").indexOf("---", 1))
      .map((l) => l.slice(0, l.indexOf(":")));
    const known = keys.filter((k) => !k.startsWith("x_"));
    expect(known).toEqual(PRD_ORDER.filter((k) => known.includes(k)));
    const firstUnknown = keys.findIndex((k) => k.startsWith("x_"));
    if (firstUnknown !== -1) expect(keys.slice(firstUnknown).every((k) => k.startsWith("x_"))).toBe(true);
    const extras = keys.filter((k) => k.startsWith("x_"));
    expect(extras).toEqual(Object.keys(fm).filter((k) => k.startsWith("x_")));
  });

  test("the schema order list contains the whole PRD list in order", () => {
    expect((FRAME_KEY_ORDER as readonly string[]).filter((k) => PRD_ORDER.includes(k))).toEqual(PRD_ORDER);
  });
});

function validFrame(): FM {
  return {
    lightwell: 1,
    uid: "01K6GZ4Q8V3M2N4P5R6S7T8V9W",
    title: "The Little Fox tips",
    title_by: "auto",
    type: "screenshot",
    state: "fixed",
    captured_at: "2026-07-02T19:37:04+01:00",
    captured_via: "import",
    palette: ["#2a1f2e", "#7a4b5c"],
    light: { temperature: 0.71, brightness: 0.38, grain: 0.52, saturation: 0.41 },
    mood: ["grainy", "dusk", "warm"],
    tags: ["dusk"],
    strips: ["dusk-and-grain"],
    cloud: "off",
    enrich: { version: 1, done: true, stages: { meta: "ok", transcript: "skip:not-audio" } },
  };
}

describe("validator", () => {
  test("accepts a complete frame", () => {
    expect(validateFrame(validFrame())).toEqual([]);
  });

  const cases: Array<[string, (fm: FM) => void, string]> = [
    ["missing uid", (fm) => delete fm.uid, "uid"],
    ["bad type", (fm) => (fm.type = "gif"), "type"],
    ["8 tags", (fm) => (fm.tags = ["a", "b", "c", "d", "e", "f", "g", "h"]), "tags"],
    ["#abc palette", (fm) => (fm.palette = ["#2a1f2e", "#abc"]), "palette[1]"],
    ["mood of 4 words", (fm) => (fm.mood = ["a", "b", "c", "d"]), "mood"],
    ["bad state", (fm) => (fm.state = "ripe"), "state"],
    ["bad date", (fm) => (fm.captured_at = "2026-13-45T99:00:00+01:00"), "captured_at"],
    ["non-list strips", (fm) => (fm.strips = "dusk-and-grain"), "strips"],
    ["light.grain 1.5", (fm) => (fm.light.grain = 1.5), "light.grain"],
    ["unknown captured_via", (fm) => (fm.captured_via = "carrier-pigeon"), "captured_via"],
    ["empty title", (fm) => (fm.title = "  "), "title"],
    ["lightwell 2", (fm) => (fm.lightwell = 2), "lightwell"],
  ];
  for (const [name, mutate, path] of cases) {
    test(`reports ${path} for ${name}`, () => {
      const fm = validFrame();
      mutate(fm);
      const issues = validateFrame(fm);
      expect(issues.map((i) => i.path)).toContain(path);
      expect(issues.length).toBe(1);
    });
  }

  test("a date alone is not an ISO timestamp with offset", () => {
    const fm = validFrame();
    fm.captured_at = "2026-07-02";
    expect(validateFrame(fm).map((i) => i.path)).toContain("captured_at");
  });
});

describe("document parsing", () => {
  test("body is kept verbatim, including a missing final newline and CRLF fences", () => {
    const doc = parseFrameText("---\r\nlightwell: 1\r\n---\r\n# Hi\r\nbody");
    expect(doc.fm.lightwell).toBe(1);
    expect(doc.body).toBe("# Hi\r\nbody");
  });

  test("missing fences are reported", () => {
    expect(() => parseFrameText("no frontmatter")).toThrow();
    expect(() => parseFrameText("---\nlightwell: 1\n")).toThrow();
  });
});
