import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Paths } from "./core/paths.ts";

export interface LwEvent {
  t: string;
  e: string;
  [key: string]: unknown;
}

export const eventsPath = (p: Paths) => join(p.state, "events.jsonl");

// Local metrics only (PRD 10). A line that cannot be written is dropped, never an error for the caller.
export function appendEvent(paths: Paths, kind: string, data: Record<string, unknown> = {}): void {
  try {
    if (!existsSync(paths.state)) mkdirSync(paths.state, { recursive: true });
    const line = JSON.stringify({ t: new Date().toISOString(), e: kind, ...data });
    appendFileSync(eventsPath(paths), line + "\n");
  } catch {
    /* metrics are best effort */
  }
}

export function readEvents(paths: Paths): LwEvent[] {
  let raw: string;
  try {
    raw = readFileSync(eventsPath(paths), "utf8");
  } catch {
    return [];
  }
  const out: LwEvent[] = [];
  for (const line of raw.split("\n")) {
    if (!line) continue;
    try {
      const ev = JSON.parse(line) as LwEvent;
      if (typeof ev?.e === "string") out.push(ev);
    } catch {
      /* a torn last line is skipped */
    }
  }
  return out;
}
