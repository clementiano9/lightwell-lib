import { join } from "node:path";
import { clipJson } from "../../core/clip.ts";
import { readFrameFile } from "../../core/frame.ts";
import { loadCandidates, pickShelf, readShelfState, writeShelfState } from "../../core/resurface.ts";
import { json, type Route } from "../http.ts";

export const routes: Route[] = [
  {
    // One developed frame the owner has not opened for two weeks, or null. Stable through the day.
    method: "GET",
    pattern: "/api/shelf",
    handler: ({ d }) => {
      d.syncIfStale();
      const prev = readShelfState(d.paths);
      const { pick, state } = pickShelf(loadCandidates(d.db), d.now(), prev);
      if (!prev || prev.date !== state.date || prev.uid !== state.uid) writeShelfState(d.paths, state);
      if (!pick) return json(null);
      const file = join(d.paths.library, pick.path);
      return json(clipJson(d.paths, file, readFrameFile(file).fm));
    },
  },
];
