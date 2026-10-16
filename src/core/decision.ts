import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./fsutil.ts";
import { isoLocal } from "./ids.ts";
import type { Paths } from "./paths.ts";

// What a harness hook decided when it handed over no sheet. Kept apart from sheets so `taste why` can explain a silent prompt.
export interface Decision {
  at: string;
  harness: string;
  event: string;
  fired: boolean;
  reason: string;
  term: string | null;
  prompt_head: string | null;
  library_empty: boolean;
}

export const decisionPath = (paths: Paths): string => join(paths.state, "last-decision.json");

export function recordDecision(paths: Paths, d: Omit<Decision, "at">, now: Date = new Date()): void {
  try {
    mkdirSync(paths.state, { recursive: true });
    writeFileAtomic(decisionPath(paths), JSON.stringify({ at: isoLocal(now), ...d }) + "\n");
  } catch {
    /* a decision that cannot be written is not worth a failed prompt */
  }
}

export function readDecision(paths: Paths): Decision | null {
  try {
    const v = JSON.parse(readFileSync(decisionPath(paths), "utf8")) as Partial<Decision>;
    if (typeof v.at !== "string" || Number.isNaN(Date.parse(v.at))) return null;
    return {
      at: v.at,
      harness: typeof v.harness === "string" ? v.harness : "cli",
      event: typeof v.event === "string" ? v.event : "UserPromptSubmit",
      fired: v.fired === true,
      reason: typeof v.reason === "string" ? v.reason : "none",
      term: typeof v.term === "string" ? v.term : null,
      prompt_head: typeof v.prompt_head === "string" ? v.prompt_head : null,
      library_empty: v.library_empty === true,
    };
  } catch {
    return null;
  }
}
