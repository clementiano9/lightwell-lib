// @dr DR-33
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { NOT_THIS_FACTOR } from "../../src/search/rank.ts";
import { readSheet } from "../../src/core/sheets.ts";
import { pathsOf } from "../daemon-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const PROMPTS = [
  { q: "grainy dusk warm", mood: [["grainy", "dusk", "warm"], ["dusk", "warm"], ["grainy", "warm"], ["warm", "soft"], ["dusk", "cool"], ["grainy", "dusk"]] },
  { q: "dusty rose card", mood: [["bright", "soft"], ["warm", "soft"], ["muted", "soft"], ["bright", "muted"], ["soft", "clean"], ["muted", "clean"]] },
  { q: "bold grotesque wordmark", mood: [["bright", "clean"], ["clean", "cool"], ["bright", "cool"], ["muted", "clean"], ["bright", "soft"], ["cool", "muted"]] },
];

// Six frames per prompt that all say something about it, so the top five is a real contest.
function library(): void {
  const paths = pathsOf(sb);
  for (const [p, { q, mood }] of PROMPTS.entries()) {
    mood.forEach((m, i) => {
      seedFrame(paths, {
        title: `${q} ${String.fromCharCode(97 + i)}`,
        fm: {
          mood: m,
          palette: [["#2a1f2e", "#d9a066"], ["#c58a90", "#ffffff"], ["#ffffff", "#1c2b38"]][p]!,
          light: { temperature: 0.7 - i * 0.08, brightness: 0.4 + i * 0.05, grain: i < 3 ? 0.6 : 0.1, saturation: 0.4 },
          tags: [q.split(" ")[1]!, q.split(" ")[2]!],
          ...(i === 0 ? { note: q } : {}),
        },
      });
    });
  }
}

const digest = async (prompt: string, extra: string[] = []) =>
  (await taste(sb, ["digest", "--for", prompt, "--json", ...extra])).json<{ sheet_id: string | null; frames: Array<{ uid: string; title: string; score: number }> }>();
const mark = (uid: string, verdict: "used" | "not-this", extra: string[] = []) => taste(sb, ["feedback", uid, verdict, ...extra]);

describe("harness feedback in ranking (M4-T8, DR-33)", () => {
  for (const { q } of PROMPTS) {
    test(`one not-this mark takes the top frame for "${q}" out of the digest, a second keeps it out`, async () => {
      library();
      const before = await digest(q);
      expect(before.frames.length).toBeGreaterThanOrEqual(3);
      const top = before.frames[0]!;
      expect(top.score).toBeGreaterThan(0.25);

      expect((await mark(top.uid, "not-this")).code).toBe(0);
      const once = await digest(q);
      expect(once.frames.map((f) => f.uid)).not.toContain(top.uid);
      expect(once.frames.length).toBeGreaterThanOrEqual(3);
      const searched = (await taste(sb, ["search", q, "--json", "--limit", "20"])).json<{ results: Array<{ uid: string; score: number }> }>().results;
      expect(searched.find((r) => r.uid === top.uid)?.score ?? 0).toBeLessThan(0.25);

      expect((await mark(top.uid, "not-this")).stdout).toContain("not this 2");
      const twice = await digest(q);
      expect(twice.frames.slice(0, 5).map((f) => f.uid)).not.toContain(top.uid);
      expect(twice.frames.map((f) => f.uid)).not.toContain(top.uid);

      const search = (await taste(sb, ["search", q, "--json", "--limit", "20"])).json<{ results: Array<{ uid: string; score: number }> }>().results;
      const s = search.find((r) => r.uid === top.uid);
      expect(s === undefined || s.score < 0.25).toBe(true);
      if (s) expect(s.score).toBeLessThanOrEqual(Math.round(top.score * NOT_THIS_FACTOR ** 2 * 1000) / 1000 + 0.001);
    });
  }

  test("the penalty is multiplicative: one mark takes even a perfect match under the floor, a used frame is not penalised", async () => {
    expect(NOT_THIS_FACTOR * 1).toBeLessThan(0.25);
    library();
    const q = PROMPTS[0]!.q;
    const base = (await taste(sb, ["search", q, "--json", "--limit", "20"])).json<{ results: Array<{ uid: string; score: number }> }>().results;
    const target = base[2]!;
    await mark(target.uid, "not-this");
    const one = (await taste(sb, ["search", q, "--json", "--limit", "20"])).json<{ results: Array<{ uid: string; score: number }> }>().results.find((r) => r.uid === target.uid)!;
    expect(one.score).toBeLessThanOrEqual(Math.round(target.score * NOT_THIS_FACTOR * 1000) / 1000 + 0.001);
    expect(one.score).toBeGreaterThan(target.score * NOT_THIS_FACTOR * 0.5);
    expect(one.score).toBeLessThan(0.25);
    await mark(base[0]!.uid, "used");
    const after = (await taste(sb, ["search", q, "--json", "--limit", "20"])).json<{ results: Array<{ uid: string; score: number }> }>().results;
    expect(after.find((r) => r.uid === base[0]!.uid)!.score).toBeGreaterThanOrEqual(base[0]!.score);
  });

  test("taste feedback --sheet records the verdict in the sheet and counts it once per frame per sheet", async () => {
    library();
    const first = await digest(PROMPTS[0]!.q, ["--save"]);
    expect(first.sheet_id).toMatch(/^s-/);
    const uid = first.frames[1]!.uid;
    const sheet = first.sheet_id!;

    const used = await mark(uid, "used", ["--sheet", sheet]);
    expect(used.code).toBe(0);
    expect(used.stdout).toContain("used 1, not this 0");
    expect((await mark(uid, "used", ["--sheet", sheet])).stdout).toContain("used 1, not this 0");
    expect(readSheet(pathsOf(sb), sheet)!.meta.feedback).toEqual({ [uid]: "used" });

    const flipped = await mark(uid, "not-this", ["--sheet", sheet]);
    expect(flipped.stdout).toContain("used 0, not this 1");
    expect(readSheet(pathsOf(sb), sheet)!.meta.feedback).toEqual({ [uid]: "not_this" });
    const why = (await taste(sb, ["why", "--sheet", sheet])).stdout;
    expect(why).toContain("[not this]");
    expect((await digest(PROMPTS[0]!.q)).frames.map((f) => f.uid)).not.toContain(uid);

    const second = await digest(PROMPTS[0]!.q, ["--save"]);
    await mark(uid, "not-this", ["--sheet", second.sheet_id!]);
    const frame = (await taste(sb, ["get", uid, "--json"])).json<any>();
    expect(frame.feedback).toMatchObject({ used: 0, not_this: 2 });
    expect((await digest(PROMPTS[0]!.q)).frames.map((f) => f.uid)).not.toContain(uid);
  });

  test("a wrong sheet id exits 3 and changes nothing; a bad verdict exits 2", async () => {
    library();
    const top = (await digest(PROMPTS[0]!.q)).frames[0]!;
    expect((await mark(top.uid, "not-this", ["--sheet", "s-20200101-000000-aaaa"])).code).toBe(3);
    expect((await taste(sb, ["get", top.uid, "--json"])).json<any>().feedback?.not_this ?? 0).toBe(0);
    expect((await taste(sb, ["feedback", top.uid, "meh"])).code).toBe(2);
  });

  test("a rejected frame is not filled in from a pinned group either, and after two marks the patch lists it under avoid", async () => {
    library();
    const paths = pathsOf(sb);
    const pinned = seedFrame(paths, { title: "Pinned favourite", fm: { mood: ["cool", "night"], palette: ["#0e0b16"], strips: ["favs"], feedback: { used: 3, not_this: 0, last: null } } });
    await Bun.write(`${sb.home}/strips/favs.md`, "---\nlightwell: 1\nslug: favs\ntitle: favs\npinned: true\norder: 0\nby: owner\ncreated_at: 2026-10-01T09:00:00+01:00\n---\nfavourites\n");
    expect((await digest("something unrelated entirely about trains")).frames.map((f) => f.uid)).toContain(pinned.uid);
    await mark(pinned.uid, "not-this");
    expect((await digest("something unrelated entirely about trains")).frames.map((f) => f.uid)).not.toContain(pinned.uid);
    await taste(sb, ["reindex"]);
    expect(await Bun.file(`${sb.home}/PATCH.md`).text()).not.toContain("avoid: Pinned favourite");
    await mark(pinned.uid, "not-this");
    expect((await digest("something unrelated entirely about trains")).frames.map((f) => f.uid)).not.toContain(pinned.uid);
    await taste(sb, ["reindex"]);
    expect(await Bun.file(`${sb.home}/PATCH.md`).text()).toContain("Pinned favourite");
  });
});
