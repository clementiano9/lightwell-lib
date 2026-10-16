import { HARNESSES, type Harness } from "../../core/sheets.ts";
import { gate } from "../../digest/gate.ts";
import { semanticGate } from "../../digest/semantic.ts";
import { buildDigest } from "../../digest/sheet.ts";
import { fail, json, type Route } from "../http.ts";

interface DigestBody {
  prompt?: unknown;
  harness?: unknown;
  event?: unknown;
  session?: unknown;
  cwd?: unknown;
  max?: unknown;
  gate?: unknown;
  via?: unknown;
  save?: unknown;
}

const optStr = (v: unknown, key: string): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") return fail(400, "bad_request", `${key} must be a string`);
  return v;
};

export const routes: Route[] = [
  {
    // The second stage of the design gate alone, for a hook whose keyword stage found nothing: no cache sync, no search.
    method: "POST",
    pattern: "/api/gate",
    handler: async ({ d, body }) => {
      const b = await body<{ prompt?: unknown }>();
      if (typeof b.prompt !== "string") return fail(400, "bad_request", "prompt is required");
      const keyword = gate(b.prompt);
      if (keyword.fires || keyword.reason !== "none") return json({ fires: keyword.fires, via: keyword.fires ? "keyword" : null, margin: null, ms: 0 });
      const r = await semanticGate(d.db, b.prompt, d.embed);
      return json({ fires: r?.fires ?? false, via: r?.fires ? "semantic" : null, margin: r ? Math.round(r.margin * 1000) / 1000 : null, ms: r?.ms ?? 0 });
    },
  },
  {
    method: "POST",
    pattern: "/api/digest",
    handler: async ({ d, body }) => {
      const b = await body<DigestBody>();
      if (typeof b.prompt !== "string") return fail(400, "bad_request", "prompt is required");
      const harness = (optStr(b.harness, "harness") ?? "cli") as Harness;
      if (!(HARNESSES as readonly string[]).includes(harness)) return fail(400, "bad_request", `harness must be one of ${HARNESSES.join(", ")}`);
      if (b.max !== undefined && (typeof b.max !== "number" || !Number.isInteger(b.max))) return fail(400, "bad_request", "max must be a whole number");
      if (b.gate !== undefined && typeof b.gate !== "boolean") return fail(400, "bad_request", "gate must be true or false");
      if (b.via !== undefined && b.via !== "semantic") return fail(400, "bad_request", "via must be semantic");
      d.syncIfStale();
      const r = await buildDigest(d.db, d.paths, d.config(), {
        prompt: b.prompt,
        harness,
        event: optStr(b.event, "event"),
        session: optStr(b.session, "session"),
        cwd: optStr(b.cwd, "cwd"),
        max: b.max as number | undefined,
        gate: b.gate as boolean | undefined,
        via: b.via as "semantic" | undefined,
        embed: d.embed,
        save: b.save === undefined ? true : b.save === true,
      });
      return json(r);
    },
  },
];

