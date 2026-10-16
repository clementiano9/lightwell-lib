import { readdirSync } from "node:fs";
import { companionSuffix, resolvePhoneInboxes } from "../../core/phone.ts";
import { cookieValueFor, safeEqual } from "../auth.ts";
import type { Daemon } from "../context.ts";
import { json, type Route } from "../http.ts";
import { isPaused, readDaemonInfo } from "../info.ts";

const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const FAILED_RECENT_DAYS = 7;

const count = (d: Daemon, sql: string, ...args: string[]): number => {
  try {
    return (d.db.query(sql).get(...args) as { n: number } | null)?.n ?? 0;
  } catch {
    return 0;
  }
};

// Files waiting in the watched phone folders (partial downloads and note files not counted). Numbers are for the menu-bar icon only.
function phoneWaiting(d: Daemon): number {
  let n = 0;
  for (const t of resolvePhoneInboxes(d.paths, process.env, d.config())) {
    if (!t.dir) continue;
    try {
      for (const e of readdirSync(t.dir, { withFileTypes: true })) {
        if (!e.isFile() || companionSuffix(e.name) || /\.(crdownload|part|tmp|download|partial)$/i.test(e.name)) continue;
        if (!e.name.startsWith(".") || /^\..+\.icloud$/.test(e.name)) n++;
      }
    } catch {
      /* missing or unreadable folder: nothing waiting */
    }
  }
  return n;
}

export const routes: Route[] = [
  {
    method: "GET",
    pattern: "/health",
    open: true,
    handler: ({ d }) =>
      json({
        ok: true,
        version: d.version,
        uptime_ms: Date.now() - d.startedAt,
        paused: isPaused(d.paths),
        supervisor: readDaemonInfo(d.paths)?.supervisor ?? "none",
        developing: count(d, "SELECT COUNT(*) AS n FROM frames WHERE enrich_done = 0 AND state IN ('latent', 'developing')"),
        queue: d.queueStatus(),
        failed_recent: count(d, "SELECT COUNT(*) AS n FROM frames WHERE state = 'failed' AND julianday(captured_at) >= julianday(?)", new Date(Date.now() - FAILED_RECENT_DAYS * 86_400_000).toISOString()),
        phone: phoneWaiting(d),
      }),
  },
  {
    // `taste open` lands here with the token; the cookie then carries the browser session.
    method: "GET",
    pattern: "/auth",
    open: true,
    handler: ({ d, query }) => {
      const t = query.get("t") ?? "";
      if (!safeEqual(t, d.token())) return json({ error: "unauthorized", message: "wrong token; run `taste open`" }, 401);
      return new Response(null, {
        status: 302,
        headers: {
          location: "/",
          "set-cookie": `lw=${cookieValueFor(d.token())}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE}`,
          "cache-control": "no-store",
        },
      });
    },
  },
];
