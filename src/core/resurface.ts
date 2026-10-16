import type { Database } from "bun:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./fsutil.ts";
import { localDate } from "./ids.ts";
import type { Paths } from "./paths.ts";

export { purgeLetGo } from "./letgo.ts";

export const SHELF_MIN_DAYS = 14;
export const SWEEP_MAX = 10;
export const SWEEP_GAP_DAYS = 6;
const SWEEP_MIN_AGE_DAYS = 3;
const SWEEP_RECHECK_DAYS = 180;
const DAY_MS = 86_400_000;

export interface Candidate {
  uid: string;
  path: string;
  state: string;
  captured_at: string;
  last_opened: string | null;
  sweep_last: string | null;
  strips: string[];
  // Tagged avoid, or marked not this twice: the owner does not want these held up as examples.
  avoided?: boolean;
}

export interface ShelfState {
  date: string;
  uid: string | null;
  previous: string | null;
}

export interface SweepState {
  date: string;
  uids: string[];
  // Day of the last offer, kept when a later day offers nothing, so the six-day gap survives.
  last_offered: string;
}

const daysBetween = (a: Date, b: Date): number => Math.floor((b.getTime() - a.getTime()) / DAY_MS);

// FNV-1a: the same day and frame always give the same number, so the pick is stable without storing a seed.
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

const lastTouch = (c: Candidate): Date => new Date(c.last_opened ?? c.captured_at);

export function shelfEligible(c: Candidate, now: Date): boolean {
  return c.state === "fixed" && c.avoided !== true && daysBetween(lastTouch(c), now) >= SHELF_MIN_DAYS;
}

// One developed frame the owner has not opened for two weeks. Stays the same all day and is never the day before's.
export function pickShelf(cands: readonly Candidate[], now: Date, prev: ShelfState | null): { pick: Candidate | null; state: ShelfState } {
  const today = localDate(now);
  if (prev && prev.date === today && prev.uid) {
    const kept = cands.find((c) => c.uid === prev.uid);
    if (kept) return { pick: kept, state: prev };
  }
  const previous = prev ? (prev.date === today ? prev.previous : prev.uid) : null;
  const pool = cands.filter((c) => shelfEligible(c, now) && c.uid !== previous);
  pool.sort((a, b) => hash(today + a.uid) - hash(today + b.uid) || (a.uid < b.uid ? -1 : 1));
  const pick = pool[0] ?? null;
  return { pick, state: { date: today, uid: pick?.uid ?? null, previous } };
}

export function sweepDue(now: Date, weekday: number, state: SweepState | null): boolean {
  if (now.getDay() !== weekday) return false;
  if (!state) return true;
  if (state.date === localDate(now)) return true;
  return daysBetween(new Date(`${state.last_offered}T12:00:00`), now) >= SWEEP_GAP_DAYS;
}

// At most ten frames, only on the sweep weekday, not again within six days. Ungrouped and older frames first.
export function selectSweep(cands: readonly Candidate[], now: Date, weekday: number, prev: SweepState | null): { uids: string[]; state: SweepState | null } {
  if (!sweepDue(now, weekday, prev)) return { uids: [], state: prev };
  const today = localDate(now);
  if (prev && prev.date === today) return { uids: prev.uids.slice(0, SWEEP_MAX), state: prev };
  const pool = cands.filter((c) => {
    if (c.state !== "fixed") return false;
    if (daysBetween(new Date(c.captured_at), now) < SWEEP_MIN_AGE_DAYS) return false;
    return c.sweep_last === null || daysBetween(new Date(c.sweep_last), now) >= SWEEP_RECHECK_DAYS;
  });
  pool.sort((a, b) => Number(a.strips.length > 0) - Number(b.strips.length > 0) || (a.captured_at < b.captured_at ? -1 : a.captured_at > b.captured_at ? 1 : a.uid < b.uid ? -1 : 1));
  const uids = pool.slice(0, SWEEP_MAX).map((c) => c.uid);
  return { uids, state: uids.length ? { date: today, uids, last_offered: today } : prev };
}

export function loadCandidates(db: Database): Candidate[] {
  const rows = db.query("SELECT uid, path, state, captured_at, last_opened, sweep_last, strips, tags_owner, not_this FROM frames").all() as Array<
    Omit<Candidate, "strips" | "avoided"> & { strips: string | null; tags_owner: string | null; not_this: number }
  >;
  const names = (v: string | null): string[] => {
    try {
      const x: unknown = JSON.parse(v ?? "[]");
      return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
    } catch {
      return [];
    }
  };
  return rows.map(({ tags_owner, not_this, ...r }) => ({ ...r, strips: names(r.strips), avoided: names(tags_owner).includes("avoid") || not_this >= 2 }));
}

function readState<T>(paths: Paths, name: string): T | null {
  try {
    return JSON.parse(readFileSync(join(paths.state, name), "utf8")) as T;
  } catch {
    return null;
  }
}

function writeState(paths: Paths, name: string, value: unknown): void {
  mkdirSync(paths.state, { recursive: true });
  writeFileAtomic(join(paths.state, name), JSON.stringify(value) + "\n");
}

export const readShelfState = (p: Paths) => readState<ShelfState>(p, "shelf.json");
export const writeShelfState = (p: Paths, s: ShelfState) => writeState(p, "shelf.json", s);
export const readSweepState = (p: Paths) => readState<SweepState>(p, "sweep.json");
export const writeSweepState = (p: Paths, s: SweepState) => writeState(p, "sweep.json", s);
