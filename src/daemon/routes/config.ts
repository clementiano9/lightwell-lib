import { saveConfig } from "../../core/config.ts";
import { RETENTION_CHOICES, retentionDays } from "../../core/letgo.ts";
import { anthropicApiKey, clearAnthropicApiKey, setAnthropicApiKey } from "../../core/secrets.ts";
import { fail, json, type Route } from "../http.ts";

// Owner-only (Settings). This is the sole path that can turn cloud.enabled on: never a daemon patch, and never
// the install/rebuild step, which only ever replaces the app's code (PRD 5.10).
export const routes: Route[] = [
  {
    method: "PATCH",
    pattern: "/api/config/cloud",
    handler: async ({ d, body }) => {
      const b = await body<{ enabled?: unknown; auto?: unknown; provider?: unknown; api_key?: unknown }>();
      const known = new Set(["enabled", "auto", "provider", "api_key"]);
      for (const k of Object.keys(b)) if (!known.has(k)) return fail(400, "bad_request", `unknown field: ${k}`);

      const patch: Record<string, unknown> = {};
      if (b.enabled !== undefined) {
        if (typeof b.enabled !== "boolean") return fail(400, "bad_request", "enabled must be a boolean");
        patch.enabled = b.enabled;
      }
      if (b.auto !== undefined) {
        if (typeof b.auto !== "boolean") return fail(400, "bad_request", "auto must be a boolean");
        patch.auto = b.auto;
      }
      if (b.provider !== undefined) {
        if (b.provider !== "cli" && b.provider !== "api") return fail(400, "bad_request", "provider must be cli or api");
        patch.provider = b.provider;
      }
      if (b.api_key !== undefined) {
        if (typeof b.api_key !== "string") return fail(400, "bad_request", "api_key must be a string");
        const key = b.api_key.trim();
        const ok = key ? await setAnthropicApiKey(key) : await clearAnthropicApiKey();
        if (!ok) return fail(500, "keychain_error", "could not update the Keychain item");
      }

      const config = saveConfig(d.paths, { cloud: patch });
      const has_key = (await anthropicApiKey(process.env)) !== null;
      return json({ cloud: { ...config.cloud, has_key } });
    },
  },
  {
    method: "PATCH",
    pattern: "/api/config/capture",
    handler: async ({ d, body }) => {
      const b = await body<{ trash_original?: unknown }>();
      for (const k of Object.keys(b)) if (k !== "trash_original") return fail(400, "bad_request", `unknown field: ${k}`);
      if (typeof b.trash_original !== "boolean") return fail(400, "bad_request", "trash_original must be a boolean");
      return json({ capture: saveConfig(d.paths, { capture: { trash_original: b.trash_original } }).capture });
    },
  },
  {
    method: "PATCH",
    pattern: "/api/config/library",
    handler: async ({ d, body }) => {
      const b = await body<{ sweep_weekday?: unknown; letgo_days?: unknown }>();
      for (const k of Object.keys(b)) if (k !== "sweep_weekday" && k !== "letgo_days") return fail(400, "bad_request", `unknown field: ${k}`);
      const patch: { sweep_weekday?: number; letgo_days?: number } = {};
      if (b.sweep_weekday !== undefined) {
        const day = b.sweep_weekday;
        if (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 6) return fail(400, "bad_request", "sweep_weekday must be 0 to 6, 0 for Sunday");
        patch.sweep_weekday = day;
      }
      if (b.letgo_days !== undefined) {
        if (!(RETENTION_CHOICES as readonly unknown[]).includes(b.letgo_days)) return fail(400, "bad_request", "letgo_days must be 7, 30 or 90");
        patch.letgo_days = b.letgo_days as number;
      }
      const config = saveConfig(d.paths, patch);
      return json({ sweep_weekday: config.sweep_weekday, letgo_days: retentionDays(d.paths) });
    },
  },
];
