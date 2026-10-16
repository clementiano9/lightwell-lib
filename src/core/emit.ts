import { appendEvent } from "../events.ts";

// Metric events stay on this Mac in <state>/events.jsonl (PRD 10); the writer lives in src/events.ts.
export const emit = appendEvent;
