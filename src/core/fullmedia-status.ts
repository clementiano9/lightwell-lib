// DR-14: what became of the owner's request for full media. Kept in the state folder so a failure outlives the daemon.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./fsutil.ts";
import type { Paths } from "./paths.ts";
import type { FM } from "./schema.ts";

export const FULL_MEDIA_REASONS = {
  tool: "the video download tool (yt-dlp) is not installed",
  refused: "the site refused the download",
  timeout: "the download timed out",
  nothing: "no media was found at this link",
  offline: "the network is switched off",
  other: "the download did not finish",
} as const;
export type FullMediaReason = keyof typeof FULL_MEDIA_REASONS;

export class FullMediaError extends Error {
  constructor(
    public reason: FullMediaReason,
    message: string = FULL_MEDIA_REASONS[reason],
  ) {
    super(message);
  }
}

export interface FullMediaStatus {
  status: "none" | "fetching" | "failed" | "kept";
  reason?: string;
}

interface Entry {
  status: "fetching" | "failed";
  reason?: string;
  pid?: number;
}

const file = (paths: Paths) => join(paths.state, "full-media.json");

function readAll(paths: Paths): Record<string, Entry> {
  try {
    const v: unknown = JSON.parse(readFileSync(file(paths), "utf8"));
    return v && typeof v === "object" ? (v as Record<string, Entry>) : {};
  } catch {
    return {};
  }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

function write(paths: Paths, uid: string, entry: Entry | null): void {
  const all = readAll(paths);
  if (entry) all[uid] = entry;
  else delete all[uid];
  mkdirSync(paths.state, { recursive: true });
  writeFileAtomic(file(paths), JSON.stringify(all) + "\n");
}

export const fullMediaStarted = (paths: Paths, uid: string): void => write(paths, uid, { status: "fetching", pid: process.pid });
export const fullMediaDone = (paths: Paths, uid: string): void => write(paths, uid, null);
export const fullMediaFailed = (paths: Paths, uid: string, e: unknown): void =>
  write(paths, uid, { status: "failed", reason: FULL_MEDIA_REASONS[e instanceof FullMediaError ? e.reason : "other"] });

export function fullMediaStatus(paths: Paths, fm: FM): FullMediaStatus {
  if (fm.assets?.full_media === true) return { status: "kept" };
  const e = readAll(paths)[String(fm.uid)];
  if (!e) return { status: "none" };
  if (e.status === "failed") return { status: "failed", reason: e.reason };
  // A fetch whose process is gone will never finish.
  return e.pid && alive(e.pid) ? { status: "fetching" } : { status: "failed", reason: FULL_MEDIA_REASONS.other };
}
