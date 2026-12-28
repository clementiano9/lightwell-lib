import { FRAME_TYPES, type FrameType } from "../../core/schema.ts";
import { likePage, searchPage } from "../../search/rank.ts";
import { hasVector } from "../../search/vectors.ts";
import { fail, intParam, json, unit, type Route } from "../http.ts";

const withThumbUrl = <T extends { thumb: string | null }>(r: T) => ({ ...r, thumb_url: r.thumb ? `/${r.thumb}` : null });

export const routes: Route[] = [
  {
    method: "GET",
    pattern: "/api/search",
    handler: async ({ d, query }) => {
      const q = (query.get("q") ?? "").trim();
      const like = query.get("like");
      const type = query.get("type");
      if (type && !(FRAME_TYPES as readonly string[]).includes(type)) return fail(400, "bad_request", `type must be one of ${FRAME_TYPES.join(", ")}`);
      const limit = intParam(query.get("limit"), "limit", 20, 1, 100);
      const offset = intParam(query.get("offset"), "offset", 0, 0, 1_000_000);
      d.syncIfStale();
      if (like) {
        const row = d.db.query("SELECT uid FROM frames WHERE uid = ?").get(like);
        if (!row) return fail(404, "not_found", "no such frame");
        if (!hasVector(d.db, like, "image")) return fail(409, "not_developed", "this frame has no feature print yet; look-alike search needs it developed on this Mac");
        const page = likePage(d.db, d.paths, like, { type: (type as FrameType | null) ?? null, offset, limit });
        return json({ ...page, results: page.results.map(withThumbUrl) });
      }
      if (!q) return fail(400, "bad_request", "q is required (or like=<uid>)");
      const page = await searchPage(d.db, d.paths, q, {
        limit,
        offset,
        type: (type as FrameType | null) ?? null,
        temp: unit(query.get("temp"), "temp"),
        bright: unit(query.get("bright"), "bright"),
      });
      // Later pages are the same search scrolled further, so they are not counted again.
      if (offset === 0) d.emit("search", { results: page.results.length, via: "api" });
      return json({ ...page, results: page.results.map(withThumbUrl) });
    },
  },
];
