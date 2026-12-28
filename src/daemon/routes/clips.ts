import { existsSync } from "node:fs";
import { basename, extname, isAbsolute, join } from "node:path";
import { browseFrames } from "../../core/browse.ts";
import { clipJson } from "../../core/clip.ts";
import { applyClipPatch, parseClipPatch, stripsNeeded } from "../../core/clip-patch.ts";
import { ensureStrip } from "../../core/edit.ts";
import { groupCloud } from "../../core/group-cloud.ts";
import { fullMediaDone, fullMediaFailed, fullMediaStarted, fullMediaStatus } from "../../core/fullmedia-status.ts";
import { restorePalette } from "../../enrich/restore-palette.ts";
import { CliError, EXIT } from "../../core/errors.ts";
import { readFrameFile, updateFrameFile } from "../../core/frame.ts";
import { ingest, parseVia, sniffImageExt, type IngestInput } from "../../core/ingest.ts";
import { frameRel } from "../../core/library.ts";
import { letGo, restoreFrame } from "../../core/letgo.ts";
import { ALREADY_KEPT_LABEL, buildMarkAsync, type Mark } from "../../core/mark.ts";
import { KEPT_LABEL } from "../../core/labels.ts";
import { enqueue, isRetryable } from "../../core/queue.ts";
import type { Daemon } from "../context.ts";
import { fail, intParam, json, type Route } from "../http.ts";

const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/svg+xml": "svg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const UID_OR_ID = /^[0-9A-Za-z][0-9A-Za-z_-]{0,119}$/;

interface ClipBody {
  kind?: string;
  url?: string;
  text?: string;
  path?: string;
  data_b64?: string;
  mime?: string;
  name?: string;
  title?: string;
  note?: string;
  for?: string;
  via?: string;
  mark?: boolean;
  source?: { app?: string; context?: string };
}

const str = (v: unknown, key: string): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") return fail(400, "bad_request", `${key} must be a string`);
  return v;
};

function toIngestInput(b: ClipBody): IngestInput {
  const kind = b.kind ?? (b.url ? "url" : b.text !== undefined ? "text" : b.path ? "file" : b.data_b64 ? "image_b64" : undefined);
  if (!kind) return fail(400, "bad_request", "send kind: url, text, file or image_b64");
  const base = {
    title: str(b.title, "title"),
    note: str(b.note, "note"),
    for: str(b.for, "for"),
    via: parseVia(str(b.via, "via")),
    source: b.source && typeof b.source === "object" ? { app: str(b.source.app, "source.app"), context: str(b.source.context, "source.context") } : undefined,
  };
  switch (kind) {
    case "url":
      return { ...base, kind: "url", url: str(b.url, "url") ?? fail(400, "bad_request", "url is required") };
    case "text":
      return { ...base, kind: "text", text: str(b.text, "text") ?? fail(400, "bad_request", "text is required") };
    case "file": {
      const path = str(b.path, "path");
      if (path) {
        if (!isAbsolute(path)) return fail(400, "bad_request", "path must be absolute");
        return { ...base, kind: "file", path, name: str(b.name, "name") };
      }
      return bytesInput(b, base);
    }
    case "image_b64":
      return bytesInput(b, base);
    default:
      return fail(400, "bad_request", `unknown kind '${kind}'`);
  }
}

function bytesInput(b: ClipBody, base: Omit<IngestInput, "kind">): IngestInput {
  const data = str(b.data_b64, "data_b64");
  if (!data) return fail(400, "bad_request", "data_b64 is required");
  const bytes = new Uint8Array(Buffer.from(data, "base64"));
  if (bytes.length === 0) return fail(400, "bad_request", "data_b64 is empty");
  const name = str(b.name, "name");
  const mime = str(b.mime, "mime")?.toLowerCase().split(";")[0]?.trim();
  const ext = (mime && MIME_EXT[mime]) || sniffImageExt(bytes) || (name ? extname(name).slice(1).toLowerCase() : "") || "bin";
  return { ...base, kind: "file", bytes, ext, name };
}

export function fileForRef(d: Daemon, ref: string): string {
  if (!UID_OR_ID.test(ref)) return fail(404, "not_found", "no such frame");
  const find = (): string | null => {
    const row = d.db.query("SELECT path FROM frames WHERE uid = ? OR id = ?").get(ref, ref) as { path: string } | null;
    const f = row ? join(d.paths.library, row.path) : null;
    return f && existsSync(f) ? f : null;
  };
  const hit = find();
  if (hit) return hit;
  d.syncIfStale(0);
  return find() ?? fail(404, "not_found", "no such frame");
}

function readDoc(file: string) {
  try {
    return readFrameFile(file);
  } catch (e) {
    throw new CliError(EXIT.invalid, `${file}: ${(e as Error).message}`);
  }
}

function pruneIdempotency(d: Daemon, now: number): void {
  for (const [k, v] of d.idempotency) if (now - v.at > IDEMPOTENCY_TTL_MS) d.idempotency.delete(k);
}

export const routes: Route[] = [
  {
    method: "POST",
    pattern: "/api/clips",
    handler: async ({ d, req, body }) => {
      const key = req.headers.get("idempotency-key");
      const now = Date.now();
      pruneIdempotency(d, now);
      if (key) {
        const prior = d.idempotency.get(key);
        if (prior) return json(prior.body, prior.status, { "idempotent-replay": "true" });
      }
      const parsed = await body<ClipBody>();
      const input = toIngestInput(parsed);
      const t0 = performance.now();
      let r;
      try {
        r = ingest(d.paths, input);
      } catch (e) {
        if (!isRetryable(e)) throw e;
        enqueue(d.paths, input, (e as Error).message);
        return json({ error: "not_kept", message: `not kept, retrying (${(e as Error).message})`, queued: true }, 503);
      }
      if (!r.duplicate) {
        d.indexRel(frameRel(r.id));
        d.onLibraryChanged();
      }
      const mark: Mark = parsed.mark === false
        ? { label: r.duplicate ? ALREADY_KEPT_LABEL : KEPT_LABEL, ledge: "fresh", thumb_data_url: null }
        : await buildMarkAsync(d.paths, r);
      d.emit("capture", { via: input.via ?? "cli", ms: Math.round(performance.now() - t0), duplicate: r.duplicate });
      const out = { uid: r.uid, id: r.id, path: r.path, state: r.state, type: r.type, title: r.title, duplicate: r.duplicate, mark };
      const status = r.duplicate ? 200 : 202;
      if (key) d.idempotency.set(key, { at: now, status, body: out });
      return json(out, status);
    },
  },
  {
    method: "GET",
    pattern: "/api/clips",
    handler: ({ d, query }) => {
      d.syncIfStale();
      const { rows, next } = browseFrames(d.db, {
        ledges: query.get("ledge")?.split(",").filter(Boolean),
        strip: query.get("strip") ?? undefined,
        type: query.get("type") ?? undefined,
        state: query.get("state") ?? undefined,
        cursor: query.get("cursor") ?? undefined,
        limit: intParam(query.get("limit"), "limit", 50, 1, 100),
      });
      const items: Array<Record<string, unknown>> = [];
      for (const r of rows) {
        const file = join(d.paths.library, r.path);
        try {
          items.push(clipJson(d.paths, file, readFrameFile(file).fm));
        } catch {
          /* removed or broken since the cache was read */
        }
      }
      return json({ items, next });
    },
  },
  {
    method: "GET",
    pattern: "/api/projects",
    handler: ({ d }) => {
      d.syncIfStale();
      const rows = d.db
        .query("SELECT for_project AS p FROM frames WHERE for_project IS NOT NULL AND for_project != '' GROUP BY for_project ORDER BY max(captured_at) DESC, for_project")
        .all() as Array<{ p: string }>;
      return json({ items: rows.map((r) => r.p) });
    },
  },
  {
    method: "GET",
    pattern: "/api/clips/:uid",
    handler: ({ d, params }) => {
      const file = fileForRef(d, params.uid!);
      const doc = readDoc(file);
      return json(clipJson(d.paths, file, doc.fm, doc.body));
    },
  },
  {
    method: "PATCH",
    pattern: "/api/clips/:uid",
    handler: async ({ d, params, body }) => {
      const file = fileForRef(d, params.uid!);
      const patch = parseClipPatch(await body());
      for (const s of stripsNeeded(patch)) ensureStrip(d.paths, s.slug, s.title, d.now());
      let before: { note?: string; auto: string[] } = { auto: [] };
      const res = updateFrameFile(file, (doc) => {
        before = { note: doc.fm.note, auto: (doc.fm.tags ?? []).filter((t: string) => !(doc.fm.tags_owner ?? []).includes(t)) };
        applyClipPatch(doc, patch, d.now());
      });
      let saved = res;
      if (patch.palette === null && !res.fm.palette) {
        await restorePalette(d.paths, file);
        saved = { ...res, ...readDoc(file) };
      }
      d.indexRel(frameRel(basename(file, ".md")));
      d.onLibraryChanged();
      if (patch.strips_add?.length && groupCloud(d.paths).size) d.queueFrames([frameRel(basename(file, ".md"))]);
      if (patch.note && !before.note) d.emit("note_added", { uid: res.fm.uid });
      for (const t of patch.tags_remove ?? []) if (before.auto.includes(t)) d.emit("tag_removed", { uid: res.fm.uid, by_auto: true });
      return json(clipJson(d.paths, file, saved.fm, saved.body));
    },
  },
  {
    method: "POST",
    pattern: "/api/clips/:uid/full-media",
    handler: async ({ d, params, body }) => {
      const file = fileForRef(d, params.uid!);
      const b = await body<{ confirm?: unknown }>();
      if (b.confirm !== true) return fail(400, "confirm_required", "full media needs {confirm: true}; it downloads the original, which may be protected");
      const enrich = d.enricher;
      if (!enrich?.fullMedia) return fail(501, "unavailable", "full media needs the enrichment pipeline, which is not built into this daemon");
      const rel = frameRel(basename(file, ".md"));
      const { fm } = readDoc(file);
      const uid = String(fm.uid);
      if (fullMediaStatus(d.paths, fm).status === "fetching") return json({ queued: true }, 202);
      fullMediaStarted(d.paths, uid);
      void enrich.fullMedia(d.paths, rel).then(
        () => {
          fullMediaDone(d.paths, uid);
          d.indexRel(rel);
        },
        (e) => {
          fullMediaFailed(d.paths, uid, e);
          d.log(`full media for ${rel} failed: ${(e as Error).message}`);
        },
      );
      return json({ queued: true }, 202);
    },
  },
  {
    method: "DELETE",
    pattern: "/api/clips/:uid",
    handler: ({ d, params }) => {
      const file = fileForRef(d, params.uid!);
      const doc = readDoc(file);
      const id = basename(file, ".md");
      letGo(d.paths, id, d.now());
      d.indexRel(frameRel(id));
      d.onLibraryChanged();
      return json({ let_go: true, uid: doc.fm.uid, id });
    },
  },
  {
    // Undo for let go (the Sweep shows it for 10 seconds).
    method: "POST",
    pattern: "/api/clips/:uid/restore",
    handler: ({ d, params }) => {
      const { id, rel } = restoreFrame(d.paths, params.uid!);
      d.indexRel(rel);
      d.onLibraryChanged();
      const file = join(d.paths.library, rel);
      return json(clipJson(d.paths, file, readDoc(file).fm), 200, { "x-lightwell-id": id });
    },
  },
];
