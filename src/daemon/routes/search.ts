import { FRAME_TYPES, type FrameType } from "../../core/schema.ts";
import { likeFrames, search } from "../../search/rank.ts";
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
      const limit = intParam(query.get("limit"), "limit", 20, 1, 50);
      d.syncIfStale();
      if (like) {
        const row = d.db.query("SELECT uid FROM frames WHERE uid = ?").get(like);
        if (!row) return fail(404, "not_found", "no such frame");
        if (!hasVector(d.db, like, "image")) return fail(409, "not_developed", "this frame has no feature print yet; look-alike search needs it developed on this Mac");
        return json({ results: likeFrames(d.db, d.paths, like, limit).map(withThumbUrl) });
      }
      if (!q) return fail(400, "bad_request", "q is required (or like=<uid>)");
      const results = await search(d.db, d.paths, q, {
        limit,
        type: (type as FrameType | null) ?? null,
        temp: unit(query.get("temp"), "temp"),
        bright: unit(query.get("bright"), "bright"),
      });
      d.emit("search", { results: results.length, via: "api" });
      return json({ results: results.map(withThumbUrl) });
    },
  },
];
