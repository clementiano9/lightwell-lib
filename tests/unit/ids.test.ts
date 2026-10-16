// @dr DR-10
import { describe, expect, test } from "bun:test";
import { frameSlug, isoLocal, makeId, slugify, ulid, ulidFactory } from "../../src/core/ids.ts";

describe("slugify", () => {
  test("lowercase ASCII words joined by dashes", () => {
    expect(slugify("The Little Fox Tips iPhone")).toBe("the-little-fox-tips-iphone");
  });

  test("accents fold to ASCII", () => {
    expect(slugify("Volcán")).toBe("volcan");
    expect(slugify("Crème brûlée à la façon de Ødegård")).toBe("creme-brulee-a-la-facon-de-odegard");
  });

  test("40 character cap falls on a word boundary", () => {
    const s = slugify("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda");
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s).toBe("alpha-beta-gamma-delta-epsilon-zeta-eta");
    expect("alpha beta gamma delta epsilon zeta eta theta".startsWith(s.replaceAll("-", " "))).toBe(true);
  });

  test("a single word longer than the cap is cut", () => {
    expect(slugify("x".repeat(60)).length).toBe(40);
  });

  test("punctuation and apostrophes disappear", () => {
    expect(slugify("Don't --- panic!!! (v2)")).toBe("dont-panic-v2");
  });
});

describe("frame ids", () => {
  const d = new Date(2026, 9, 1, 14, 23, 5);

  test("empty title gives <type>-<HHMM>", () => {
    expect(frameSlug("", "image", d)).toBe("image-1423");
    expect(frameSlug("!!!", "text", d)).toBe("text-1423");
    expect(frameSlug("Dusk", "image", d)).toBe("dusk");
  });

  test("id is the local capture date plus the slug", () => {
    expect(makeId(d, "dusk", () => false)).toBe("2026-10-01-dusk");
  });

  test("the second identical id gets -2, the third -3", () => {
    const taken = new Set<string>();
    const make = () => {
      const id = makeId(d, "dusk", (x) => taken.has(x));
      taken.add(id);
      return id;
    };
    expect([make(), make(), make()]).toEqual(["2026-10-01-dusk", "2026-10-01-dusk-2", "2026-10-01-dusk-3"]);
  });

  test("isoLocal carries the local offset", () => {
    expect(isoLocal(d)).toMatch(/^2026-10-01T14:23:05[+-]\d{2}:\d{2}$/);
    expect(Date.parse(isoLocal(d))).toBe(d.getTime());
  });
});

describe("ulid", () => {
  test("26 Crockford characters", () => {
    expect(ulid()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  test("1,000 ids in one millisecond are strictly increasing", () => {
    const make = ulidFactory();
    const ids = Array.from({ length: 1000 }, () => make(1_760_000_000_000));
    for (let i = 1; i < ids.length; i++) expect(ids[i]! > ids[i - 1]!).toBe(true);
    expect(new Set(ids).size).toBe(1000);
  });

  test("a clock that steps back still increases", () => {
    const make = ulidFactory();
    const a = make(1_760_000_000_005);
    const b = make(1_760_000_000_001);
    expect(b > a).toBe(true);
  });

  test("a later millisecond sorts later and encodes the time", () => {
    const make = ulidFactory();
    const a = make(1_760_000_000_000);
    const b = make(1_760_000_000_001);
    expect(b > a).toBe(true);
    expect(a.slice(0, 10) < b.slice(0, 10)).toBe(true);
  });

  test("overflow of the random part rolls into the next millisecond", () => {
    const make = ulidFactory(() => new Uint8Array(10).fill(255));
    const a = make(1_760_000_000_000);
    const b = make(1_760_000_000_000);
    expect(b > a).toBe(true);
  });
});
