import { readFileSync } from "node:fs";
import { readStrip } from "../../core/edit.ts";
import { PATCH_END, computePatch, patchFile, renderPatchBlock } from "../../core/patch.ts";
import { fail, json, type Route } from "../http.ts";

export const routes: Route[] = [
  {
    // Style tokens for the library, or for one group: computed from the frames now, plus the owner's own notes.
    method: "GET",
    pattern: "/api/patch",
    handler: ({ d, query }) => {
      d.syncIfStale();
      const strip = query.get("strip") || undefined;
      if (strip && !readStrip(d.paths, strip)) return fail(404, "not_found", "no such group");
      const patch = computePatch(d.db, { strip, now: d.now() });
      const block = renderPatchBlock(patch);
      let owner = "";
      if (!strip) {
        try {
          const text = readFileSync(patchFile(d.paths), "utf8");
          const end = text.indexOf(PATCH_END);
          owner = end === -1 ? "" : text.slice(end + PATCH_END.length).trim();
        } catch {
          /* no PATCH.md yet */
        }
      }
      return json({ strip: strip ?? null, text: block, patch, owner });
    },
  },
];
