import { get } from "../api.js";

let cached = { at: 0, promise: null };

// The doctor report takes about half a second (it probes the tools), so views share one for a minute.
export function doctor(force = false) {
  if (!force && cached.promise && Date.now() - cached.at < 60_000) return cached.promise;
  const promise = get("/api/doctor").catch(() => ({ paths: { library: "" }, daemon: {}, tools: {}, library: {} }));
  cached = { at: Date.now(), promise };
  return promise;
}
