import { statSync } from "node:fs";
import { updateFrameFile } from "./frame.ts";
import type { FM } from "./schema.ts";
import { MAX_TAGS } from "./schema.ts";
import { composeTags } from "./vocabulary.ts";

// Keys only the owner may change. The daemon's patch never overwrites them.
const OWNER_KEYS = ["note", "for", "tags_owner", "tags_removed", "strips_removed", "mood_by", "palette_by", "cloud_by"];
// Keys that are fixed once written.
const IMMUTABLE_KEYS = ["lightwell", "uid", "captured_at", "captured_via"];

const clone = <T>(v: T): T => structuredClone(v);

// Merges what an enrichment run produced into the frame as it is now. Owner edits always survive.
export function mergeDaemonPatch(current: FM, patch: FM): FM {
  const out: FM = clone(current);
  const ownMood: string[] = current.mood_by === "owner" ? (current.mood ?? []) : [];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || OWNER_KEYS.includes(key) || IMMUTABLE_KEYS.includes(key)) continue;
    if (key === "mood" && current.mood_by === "owner") continue;
    if ((key === "palette" || key === "palette_names") && current.palette_by === "owner") continue;
    switch (key) {
      case "title":
      case "title_by":
        if (current.title_by !== "owner") out[key] = clone(value);
        break;
      case "source":
        out.source = { ...(clone(value) as FM), context: current.source?.context ?? null };
        break;
      case "cloud":
        if (value === "sent" || value === "returned") {
          if (current.cloud === "on" || current.cloud === "sent") out.cloud = value;
        } else if (value === "on" && current.cloud === "sent") {
          // The daemon aborting its own in-flight call after an error or a timeout, never an owner-only off -> on.
          out.cloud = value;
        }
        break;
      case "tags": {
        const owner: string[] = current.tags_owner ?? [];
        const removed: string[] = current.tags_removed ?? [];
        const auto = (value as string[]).filter((t) => !owner.includes(t) && !removed.includes(t) && !ownMood.includes(t));
        out.tags = composeTags(owner, auto).slice(0, MAX_TAGS);
        break;
      }
      case "tags_why": {
        const tags: string[] = out.tags ?? composeTags(current.tags_owner ?? [], current.tags ?? []);
        const owner: string[] = current.tags_owner ?? [];
        out.tags_why = Object.fromEntries(Object.entries(value as Record<string, string>).filter(([t]) => tags.includes(t) && !owner.includes(t)));
        break;
      }
      case "strips": {
        const removed: string[] = current.strips_removed ?? [];
        const merged = [...(current.strips ?? [])];
        for (const s of value as string[]) if (!merged.includes(s) && !removed.includes(s)) merged.push(s);
        out.strips = merged;
        break;
      }
      default:
        out[key] = clone(value);
    }
  }
  if (out.tags && out.tags_owner) out.tags = composeTags(out.tags_owner, out.tags.filter((t: string) => !out.tags_owner.includes(t)));
  for (const k of ["tags", "tags_why", "strips"]) {
    const v = out[k];
    if (v !== undefined && ((Array.isArray(v) && v.length === 0) || (!Array.isArray(v) && typeof v === "object" && Object.keys(v).length === 0))) delete out[k];
  }
  return out;
}

// mtime of the last file state this process wrote, so a change by anyone else can be told apart from it.
const ownWrites = new Map<string, number>();

// Read-merge-write against the file on disk, so an edit made a moment ago is not lost.
export function applyDaemonPatch(file: string, patch: FM, bodyFn?: (body: string) => string): FM {
  const res = updateFrameFile(file, (doc) => {
    doc.fm = mergeDaemonPatch(doc.fm, patch);
    if (bodyFn) doc.body = bodyFn(doc.body);
  });
  ownWrites.set(file, res.mtimeMs);
  return res.fm;
}

export const quietMs = (): number => {
  const n = Number(process.env.TASTE_QUIET_MS);
  return Number.isFinite(n) && n >= 0 ? n : 1000;
};

// Waits until nobody else has touched the file for `quietMs`, so the daemon never writes into an edit in progress.
// Gives up after `maxWaitMs` (an editor that saves every few hundred ms must not starve enrichment forever).
export async function waitForQuiet(file: string, opts: { quietMs?: number; maxWaitMs?: number } = {}): Promise<void> {
  const quiet = opts.quietMs ?? quietMs();
  const deadline = Date.now() + (opts.maxWaitMs ?? 30_000);
  for (;;) {
    let mtime: number;
    try {
      mtime = statSync(file).mtimeMs;
    } catch {
      return;
    }
    if (mtime === ownWrites.get(file)) return;
    const age = Date.now() - mtime;
    if (age >= quiet || Date.now() >= deadline) return;
    await new Promise((r) => setTimeout(r, Math.min(quiet - age + 5, 250)));
  }
}

export async function applyDaemonPatchWhenQuiet(file: string, patch: FM, bodyFn?: (body: string) => string): Promise<FM> {
  await waitForQuiet(file);
  return applyDaemonPatch(file, patch, bodyFn);
}
