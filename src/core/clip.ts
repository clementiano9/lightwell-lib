import { basename, join } from "node:path";
import { splitBody } from "./frame.ts";
import type { Paths } from "./paths.ts";
import type { FM } from "./schema.ts";

const assetUrl = (id: string, rel: unknown): string | null =>
  typeof rel === "string" && rel.startsWith(`assets/${id}/`) ? `/assets/${id}/${rel.slice(`assets/${id}/`.length).split("/").map(encodeURIComponent).join("/")}` : null;

// The JSON shape of a frame in the HTTP API: the frontmatter as written, plus id, absolute path and asset URLs.
export function clipJson(paths: Paths, file: string, fm: FM, body?: string): Record<string, unknown> {
  const id = basename(file).replace(/\.md$/, "");
  const a = (fm.assets ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {
    ...fm,
    id,
    path: join(paths.library, "frames", `${id}.md`),
    urls: {
      thumb: assetUrl(id, a.thumb),
      original: assetUrl(id, a.original),
      extra: Array.isArray(a.extra) ? a.extra.map((x) => assetUrl(id, x)).filter((x): x is string => x !== null) : [],
    },
  };
  if (body !== undefined) {
    const parts = splitBody(body);
    out.sections = { text: parts.preamble, text_seen: parts.text_seen, transcript: parts.transcript, page: parts.page, owner: parts.other };
  }
  return out;
}
