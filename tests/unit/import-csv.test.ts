// @dr DR-12
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NotThisFormat } from "../../src/core/import/bookmarks.ts";
import { parseCsv, parseWhen, readCsvTable } from "../../src/core/import/csv.ts";
import { parsePocketCsv } from "../../src/core/import/pocket.ts";
import { parseRaindropCsv } from "../../src/core/import/raindrop.ts";
import { FIXTURES } from "../helpers.ts";

const fixture = (name: string) => readFileSync(join(FIXTURES, "import", name), "utf8");

describe("csv reader", () => {
  test("quotes, doubled quotes, commas and newlines inside quotes, CRLF and a byte order mark", () => {
    const text = '﻿a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n1,,3\r\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "line1\nline2"],
      ["1", "", "3"],
    ]);
  });

  test("blank lines are skipped, a missing final newline is fine, short rows are padded by name", () => {
    expect(parseCsv("a,b\n\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(readCsvTable(" URL ,Title\nhttps://a.b").records).toEqual([{ url: "https://a.b", title: "" }]);
  });

  test("dates: unix seconds, unix milliseconds, ISO 8601, and nonsense", () => {
    expect(parseWhen("1762300800")?.toISOString()).toBe("2025-11-05T00:00:00.000Z");
    expect(parseWhen("1762300800000")?.toISOString()).toBe("2025-11-05T00:00:00.000Z");
    expect(parseWhen("2025-11-03T09:12:55.000Z")?.toISOString()).toBe("2025-11-03T09:12:55.000Z");
    expect(parseWhen("")).toBeUndefined();
    expect(parseWhen("last tuesday")).toBeUndefined();
  });
});

describe("Raindrop and Pocket rows", () => {
  test("the Raindrop fixture: five rows with titles, notes (one over two lines), comma tags, folders and both date kinds", () => {
    const rows = parseRaindropCsv(fixture("raindrop.csv"));
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({ url: "https://example.com/cosmos", title: "Cosmos, the quiet one", tags: ["moodboard", "white ground"], context: "Raindrop: Inspiration/Apps" });
    expect(rows[0]!.note).toBe("Quiet white ground, imagery doing the talking.\nOne bold grotesque wordmark.");
    expect(rows[2]!.title).toBe('The "Little" Fox Tips');
    expect(rows[2]!.capturedAt?.toISOString()).toBe("2025-11-05T00:00:00.000Z");
    expect(rows[3]!.tags).toEqual([]);
    expect(rows.every((r) => r.line >= 2)).toBe(true);
  });

  test("a Raindrop file in the shorter import layout (folder,url,title,note,tags,created) reads by column name", () => {
    const rows = parseRaindropCsv('folder,url,title,note,tags,created\nA/B,https://example.com/x,T,N,"a, #b",1629980125\n');
    expect(rows[0]).toMatchObject({ url: "https://example.com/x", title: "T", note: "N", tags: ["a", "b"], context: "Raindrop: A/B" });
  });

  test("the Pocket fixture: pipe separated tags, unix seconds, status ignored; the older five column layout works too", () => {
    const rows = parsePocketCsv(fixture("pocket.csv"));
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({ title: "Hoarder App, a bookmark everything app", url: "https://example.com/hoarder", tags: ["tools", "self hosted"], context: "Pocket" });
    expect(rows[0]!.capturedAt?.toISOString()).toBe("2025-10-09T08:53:20.000Z");
    expect(rows[3]!.tags).toEqual([]);
    expect(parsePocketCsv("title,url,time_added,tags,status\nT,https://example.com/a,1760000000,x|y,unread\n")[0]!.tags).toEqual(["x", "y"]);
  });

  test("a file without a url column is refused as the wrong format", () => {
    expect(() => parseRaindropCsv("name,link\nx,y\n")).toThrow(NotThisFormat);
    expect(() => parsePocketCsv("")).toThrow(NotThisFormat);
  });
});
