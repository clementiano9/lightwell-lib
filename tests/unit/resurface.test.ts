// @dr DR-21
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { letGo, listLetGo, purgeLetGo, restoreFrame, retentionDays } from "../../src/core/letgo.ts";
import { openFresh } from "../../src/cache/fresh.ts";
import {
  loadCandidates,
  pickShelf,
  readShelfState,
  readSweepState,
  selectSweep,
  shelfEligible,
  sweepDue,
  writeShelfState,
  writeSweepState,
  type Candidate,
  type ShelfState,
  type SweepState,
} from "../../src/core/resurface.ts";
import { pathsOf } from "../daemon-helpers.ts";
import { sandbox, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const DAY = 86_400_000;
// Sunday 4 October 2026, noon local time.
const SUNDAY = new Date(2026, 9, 4, 12, 0, 0);
const at = (base: Date, days: number) => new Date(base.getTime() + days * DAY);

let counter = 0;
function cand(over: Partial<Candidate> & { daysOld?: number; openedDaysAgo?: number | null; now?: Date } = {}): Candidate {
  const now = over.now ?? SUNDAY;
  const uid = over.uid ?? `UID${String(++counter).padStart(4, "0")}`;
  return {
    uid,
    path: `frames/${uid}.md`,
    state: "fixed",
    captured_at: new Date(now.getTime() - (over.daysOld ?? 40) * DAY).toISOString(),
    last_opened: over.openedDaysAgo == null ? null : new Date(now.getTime() - over.openedDaysAgo * DAY).toISOString(),
    sweep_last: null,
    strips: [],
    ...over,
  };
}

describe("from the shelf", () => {
  test("only a developed frame untouched for two weeks qualifies", () => {
    expect(shelfEligible(cand({ daysOld: 20 }), SUNDAY)).toBe(true);
    expect(shelfEligible(cand({ daysOld: 14 }), SUNDAY)).toBe(true);
    expect(shelfEligible(cand({ daysOld: 13 }), SUNDAY)).toBe(false);
    expect(shelfEligible(cand({ daysOld: 90, state: "developing" }), SUNDAY)).toBe(false);
    expect(shelfEligible(cand({ daysOld: 90, state: "latent" }), SUNDAY)).toBe(false);
    expect(shelfEligible(cand({ daysOld: 90, state: "failed" }), SUNDAY)).toBe(false);
    expect(shelfEligible(cand({ daysOld: 90, openedDaysAgo: 3 }), SUNDAY)).toBe(false);
    expect(shelfEligible(cand({ daysOld: 90, openedDaysAgo: 30 }), SUNDAY)).toBe(true);
  });

  test("a frame tagged avoid, or marked not this twice, never comes back from the shelf", () => {
    expect(shelfEligible(cand({ daysOld: 90, avoided: true }), SUNDAY)).toBe(false);
    const paths = pathsOf(sb);
    const old = (title: string, fm: Record<string, unknown>) => seedFrame(paths, { title, daysAgo: 60, fm }).uid;
    const avoid = old("Anchor Home", { tags_owner: ["avoid"] });
    const twice = old("Disliked twice", { feedback: { used: 0, not_this: 2, last: null } });
    const once = old("Disliked once", { feedback: { used: 0, not_this: 1, last: null } });
    const plain = old("Plain", {});
    const { db } = openFresh(paths);
    try {
      const all = loadCandidates(db);
      const eligible = all.filter((c) => shelfEligible(c, new Date())).map((c) => c.uid).sort();
      expect(eligible).toEqual([once, plain].sort());
      for (let day = 0; day < 20; day++) {
        const pick = pickShelf(all, new Date(Date.now() + day * DAY), null).pick;
        expect([avoid, twice]).not.toContain(pick?.uid);
      }
    } finally {
      db.close();
    }
  });

  test("nothing eligible gives null; the pick is stable through the day", () => {
    expect(pickShelf([cand({ daysOld: 3 })], SUNDAY, null).pick).toBeNull();
    const pool = Array.from({ length: 12 }, () => cand());
    const first = pickShelf(pool, SUNDAY, null);
    expect(first.pick).not.toBeNull();
    const later = pickShelf(pool, new Date(SUNDAY.getTime() + 5 * 3_600_000), first.state);
    expect(later.pick!.uid).toBe(first.pick!.uid);
    expect(later.state).toEqual(first.state);
    expect(pickShelf(pool, SUNDAY, null).pick!.uid).toBe(first.pick!.uid);
  });

  test("opening the shelf frame does not swap it out for the rest of the day", () => {
    const pool = Array.from({ length: 5 }, () => cand());
    const first = pickShelf(pool, SUNDAY, null);
    const opened = pool.map((c) => (c.uid === first.pick!.uid ? { ...c, last_opened: SUNDAY.toISOString() } : c));
    expect(pickShelf(opened, SUNDAY, first.state).pick!.uid).toBe(first.pick!.uid);
  });

  test("the next day's pick is never the previous day's, over many days", () => {
    const pool = Array.from({ length: 6 }, () => cand());
    let state: ShelfState | null = null;
    let prev: string | null = null;
    const seen = new Set<string>();
    for (let d = 0; d < 40; d++) {
      const now = at(SUNDAY, d);
      const r = pickShelf(pool, now, state);
      expect(r.pick).not.toBeNull();
      expect(r.pick!.uid).not.toBe(prev);
      seen.add(r.pick!.uid);
      prev = r.pick!.uid;
      state = r.state;
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  test("a single eligible frame is not offered two days running", () => {
    const only = cand();
    const day1 = pickShelf([only], SUNDAY, null);
    expect(day1.pick!.uid).toBe(only.uid);
    const day2 = pickShelf([only], at(SUNDAY, 1), day1.state);
    expect(day2.pick).toBeNull();
    const day3 = pickShelf([only], at(SUNDAY, 2), day2.state);
    expect(day3.pick!.uid).toBe(only.uid);
  });

  test("the state survives in <state>/shelf.json", () => {
    const paths = pathsOf(sb);
    expect(readShelfState(paths)).toBeNull();
    const s: ShelfState = { date: "2026-10-04", uid: "U1", previous: null };
    writeShelfState(paths, s);
    expect(readShelfState(paths)).toEqual(s);
  });
});

describe("the weekly sweep", () => {
  const pool = (n: number, over: Partial<Candidate> = {}) => Array.from({ length: n }, (_, i) => cand({ daysOld: 10 + i, ...over }));

  test("offers at most ten, and only on the sweep weekday", () => {
    const frames = pool(25);
    const sunday = selectSweep(frames, SUNDAY, 0, null);
    expect(sunday.uids).toHaveLength(10);
    for (const day of [1, 2, 3, 4, 5, 6]) expect(selectSweep(frames, at(SUNDAY, day), 0, null).uids).toEqual([]);
    expect(selectSweep(frames, at(SUNDAY, 1), 1, null).uids).toHaveLength(10);
    expect(sweepDue(SUNDAY, 0, null)).toBe(true);
    expect(sweepDue(at(SUNDAY, 3), 0, null)).toBe(false);
  });

  test("not again within six days of the last offer, but the same day returns the same set", () => {
    const frames = pool(25);
    const first = selectSweep(frames, SUNDAY, 0, null);
    const sameDay = selectSweep(frames, new Date(SUNDAY.getTime() + 3_600_000), 0, first.state);
    expect(sameDay.uids).toEqual(first.uids);
    const weekAfter = selectSweep(frames, at(SUNDAY, 7), 0, first.state);
    expect(weekAfter.uids).toHaveLength(10);
    // A weekday setting changed so the next offer would fall five days later: still too soon.
    const tooSoon = selectSweep(frames, at(SUNDAY, 5), 5, first.state);
    expect(tooSoon.uids).toEqual([]);
    const sixDays = selectSweep(frames, at(SUNDAY, 6), 6, first.state);
    expect(sixDays.uids).toHaveLength(10);
  });

  test("a quiet week does not reset the gap", () => {
    const first = selectSweep(pool(25), SUNDAY, 0, null);
    const empty = selectSweep([], at(SUNDAY, 7), 0, first.state);
    expect(empty.uids).toEqual([]);
    expect(empty.state!.last_offered).toBe("2026-10-04");
  });

  test("chooses developed frames that are at least a few days old and not swept lately, ungrouped and older first", () => {
    const grouped = cand({ daysOld: 100, strips: ["dusk"] });
    const old = cand({ daysOld: 60 });
    const newer = cand({ daysOld: 20 });
    const tooNew = cand({ daysOld: 1 });
    const latent = cand({ daysOld: 50, state: "latent" });
    const sweptLately = cand({ daysOld: 70, sweep_last: at(SUNDAY, -30).toISOString() });
    const sweptLongAgo = cand({ daysOld: 80, sweep_last: at(SUNDAY, -400).toISOString() });
    const r = selectSweep([grouped, newer, tooNew, latent, sweptLately, old, sweptLongAgo], SUNDAY, 0, null);
    expect(r.uids).toEqual([sweptLongAgo.uid, old.uid, newer.uid, grouped.uid]);
  });

  test("nothing to offer leaves the state alone", () => {
    const r = selectSweep([cand({ daysOld: 1 })], SUNDAY, 0, null);
    expect(r).toEqual({ uids: [], state: null });
  });

  test("the state survives in <state>/sweep.json", () => {
    const paths = pathsOf(sb);
    expect(readSweepState(paths)).toBeNull();
    const s: SweepState = { date: "2026-10-04", uids: ["a", "b"], last_offered: "2026-10-04" };
    writeSweepState(paths, s);
    expect(readSweepState(paths)).toEqual(s);
  });
});

describe("let-go and its purge", () => {
  test("a let-go frame moves with its files, can come back, and goes after the retention period", () => {
    const paths = pathsOf(sb);
    const a = seedFrame(paths, { title: "Old one", thumb: true });
    const b = seedFrame(paths, { title: "Newer one", thumb: true });
    letGo(paths, a.id, new Date(Date.UTC(2026, 8, 1)));
    letGo(paths, b.id, new Date(Date.UTC(2026, 8, 25)));
    expect(existsSync(a.file)).toBe(false);
    expect(existsSync(join(paths.library, "let-go", a.id, "assets", "thumb.jpg"))).toBe(true);
    expect(listLetGo(paths).map((e) => e.uid).sort()).toEqual([a.uid, b.uid].sort());

    const now = new Date(Date.UTC(2026, 9, 4));
    expect(purgeLetGo(paths, now)).toBe(1);
    expect(existsSync(join(paths.library, "let-go", a.id))).toBe(false);
    expect(existsSync(join(paths.library, "let-go", b.id))).toBe(true);
    expect(purgeLetGo(paths, now, 7)).toBe(1);
    expect(listLetGo(paths)).toEqual([]);
  });

  test("restore puts the frame back, and refuses when the id was taken meanwhile", () => {
    const paths = pathsOf(sb);
    const a = seedFrame(paths, { title: "Back again", thumb: true });
    letGo(paths, a.id);
    expect(restoreFrame(paths, a.uid)).toEqual({ id: a.id, rel: a.rel });
    expect(existsSync(a.file)).toBe(true);
    expect(existsSync(join(paths.library, "assets", a.id, "thumb.jpg"))).toBe(true);
    letGo(paths, a.id);
    writeFileSync(a.file, "taken");
    expect(() => restoreFrame(paths, a.id)).toThrow(/in use again/);
    expect(() => restoreFrame(paths, "nothing")).toThrow(/nothing to restore/);
  });

  test("a let-go folder with no marker falls back to its own date, and the same id can be let go twice", () => {
    const paths = pathsOf(sb);
    mkdirSync(join(paths.library, "let-go", "stray"), { recursive: true });
    const old = new Date(Date.now() - 100 * DAY);
    utimesSync(join(paths.library, "let-go", "stray"), old, old);
    expect(purgeLetGo(paths, new Date())).toBe(1);
    const a = seedFrame(paths, { title: "Twice" });
    letGo(paths, a.id);
    writeFileSync(a.file, "x");
    letGo(paths, a.id);
    expect(listLetGo(paths)).toHaveLength(2);
  });

  test("retention is 7, 30 or 90 days in config.json and 30 otherwise", () => {
    const paths = pathsOf(sb);
    expect(retentionDays(paths)).toBe(30);
    for (const [value, want] of [[7, 7], [90, 90], [30, 30], [14, 30], ["90", 30]] as const) {
      writeFileSync(join(paths.state, "config.json"), JSON.stringify({ letgo_days: value }));
      expect(retentionDays(paths)).toBe(want);
    }
    writeFileSync(join(paths.state, "config.json"), "{not json");
    expect(retentionDays(paths)).toBe(30);
  });
});
