import type { Database } from "bun:sqlite";
import { MAX_TAGS } from "./schema.ts";

export interface VocabEntry {
  owner: number;
  auto: number;
  overridden: number;
}

export interface VocabSource {
  tags: readonly string[];
  tags_owner: readonly string[];
  tags_removed: readonly string[];
}

export function normalizeTag(raw: string): string {
  return raw.normalize("NFC").replace(/[|<>\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

export function isValidTag(tag: string): boolean {
  return tag !== "" && tag.length <= 40 && tag.split(" ").length <= 3;
}

// Terms the owner has used: counts how many frames carry each term as an owner tag, an auto tag, or an owner removal.
export function computeVocab(frames: Iterable<VocabSource>): Map<string, VocabEntry> {
  const vocab = new Map<string, VocabEntry>();
  const entry = (t: string) => {
    let e = vocab.get(t);
    if (!e) vocab.set(t, (e = { owner: 0, auto: 0, overridden: 0 }));
    return e;
  };
  for (const f of frames) {
    const owner = new Set(f.tags_owner);
    for (const t of owner) entry(t).owner++;
    for (const t of f.tags) if (!owner.has(t)) entry(t).auto++;
    for (const t of f.tags_removed) entry(t).overridden++;
  }
  return vocab;
}

function parseList(v: unknown): string[] {
  if (typeof v !== "string" || v === "") return [];
  try {
    const x: unknown = JSON.parse(v);
    return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
}

// The caller owns the transaction.
export function rebuildVocab(db: Database): number {
  const rows = db.query("SELECT tags, tags_owner, tags_removed FROM frames").all() as Array<Record<string, string | null>>;
  const vocab = computeVocab(
    rows.map((r) => ({ tags: parseList(r.tags), tags_owner: parseList(r.tags_owner), tags_removed: parseList(r.tags_removed) })),
  );
  const ins = db.query("INSERT INTO vocab(term, owner, auto, overridden) VALUES (?, ?, ?, ?)");
  db.exec("DELETE FROM vocab");
  for (const [term, e] of vocab) ins.run(term, e.owner, e.auto, e.overridden);
  return vocab.size;
}

// Owner vocabulary (PRD 5.11): every owner tag plus every mood word seen in the library.
export function ownerVocabulary(db: Database): Set<string> {
  const out = new Set<string>();
  for (const r of db.query("SELECT term FROM vocab WHERE owner > 0").all() as Array<{ term: string }>) out.add(r.term);
  for (const r of db.query("SELECT mood FROM frames WHERE mood IS NOT NULL").all() as Array<{ mood: string }>)
    for (const m of parseList(r.mood)) out.add(m);
  return out;
}

// Final tag list: owner tags first, then auto tags, never more than `max`.
export function composeTags(owner: readonly string[], auto: readonly string[], max = MAX_TAGS): string[] {
  const out: string[] = [];
  for (const t of [...owner, ...auto]) if (!out.includes(t)) out.push(t);
  return out.slice(0, max);
}
