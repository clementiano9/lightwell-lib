import { readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { splitBody } from "./frame.ts";
import type { Paths } from "./paths.ts";
import { fullMediaStatus } from "./fullmedia-status.ts";
import { readableWhy, type FM } from "./schema.ts";

const assetUrl = (id: string, rel: unknown): string | null =>
  typeof rel === "string" && rel.startsWith(`assets/${id}/`) ? `/assets/${id}/${rel.slice(`assets/${id}/`.length).split("/").map(encodeURIComponent).join("/")}` : null;

// The media the owner asked for sits in its own folder under the name the source gave it.
const MEDIA = new Set([".mp4", ".mov", ".webm", ".m4v", ".mkv", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);
function fullUrl(paths: Paths, id: string, kept: unknown): string | null {
  if (kept !== true) return null;
  try {
    const name = readdirSync(join(paths.library, "assets", id, "full")).filter((n) => !n.startsWith(".") && MEDIA.has(extname(n).toLowerCase())).sort()[0];
    return name ? assetUrl(id, `assets/${id}/full/${name}`) : null;
  } catch {
    return null;
  }
}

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
      full: fullUrl(paths, id, a.full_media),
      extra: Array.isArray(a.extra) ? a.extra.map((x) => assetUrl(id, x)).filter((x): x is string => x !== null) : [],
    },
  };
  if (fm.tags_why) out.tags_why = Object.fromEntries(Object.entries(fm.tags_why as Record<string, string>).map(([t, w]) => [t, readableWhy(String(w))]));
  out.full_media = fullMediaStatus(paths, fm);
  if (body !== undefined) {
    const parts = splitBody(body);
    out.sections = { text: parts.preamble, text_seen: parts.text_seen, transcript: parts.transcript, page: parts.page, owner: parts.other };
  }
  return out;
}
