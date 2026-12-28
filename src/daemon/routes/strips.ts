import { readStrip } from "../../core/edit.ts";
import type { Daemon } from "../context.ts";
import { createStrip, listStripInfos, setMembers, stripInfo, updateStrip, type StripEdit } from "../../core/strips.ts";
import { fail, json, type Route } from "../http.ts";

type Body = Record<string, unknown>;

function editFrom(b: Body): StripEdit {
  const edit: StripEdit = {};
  if (b.title !== undefined) {
    if (typeof b.title !== "string") return fail(400, "bad_request", "title must be a string");
    edit.title = b.title;
  }
  if (b.pinned !== undefined) {
    if (typeof b.pinned !== "boolean") return fail(400, "bad_request", "pinned must be true or false");
    edit.pinned = b.pinned;
  }
  if (b.order !== undefined) {
    if (typeof b.order !== "number" || !Number.isInteger(b.order)) return fail(400, "bad_request", "order must be a whole number");
    edit.order = b.order;
  }
  if (b.fixer !== undefined) {
    if (b.fixer !== null && typeof b.fixer !== "string") return fail(400, "bad_request", "fixer must be a string or null");
    edit.fixer = b.fixer as string | null;
  }
  if (b.cloud !== undefined) {
    if (b.cloud !== null && b.cloud !== "on" && b.cloud !== "off") return fail(400, "bad_request", "cloud must be on, off or null");
    edit.cloud = b.cloud as "on" | "off" | null;
  }
  if (b.intro !== undefined) {
    if (typeof b.intro !== "string") return fail(400, "bad_request", "intro must be a string");
    edit.intro = b.intro;
  }
  return edit;
}

function membersFrom(b: Body): string[] | undefined {
  if (b.members === undefined) return undefined;
  if (!Array.isArray(b.members) || !b.members.every((m) => typeof m === "string")) return fail(400, "bad_request", "members must be a list of frame uids");
  return b.members as string[];
}

function queueMembers(d: Daemon, slug: string): void {
  const rows = d.db.query("SELECT path FROM frames WHERE EXISTS (SELECT 1 FROM json_each(frames.strips) WHERE value = ?)").all(slug) as Array<{ path: string }>;
  d.queueFrames(rows.map((r) => r.path));
}

export const routes: Route[] = [
  {
    method: "GET",
    pattern: "/api/strips",
    handler: ({ d }) => json({ items: listStripInfos(d.paths) }),
  },
  {
    method: "GET",
    pattern: "/api/strips/:slug",
    handler: ({ d, params }) => {
      const s = readStrip(d.paths, params.slug!);
      if (!s) return fail(404, "not_found", "no such group");
      return json(stripInfo(params.slug!, s.fm, s.body));
    },
  },
  {
    method: "POST",
    pattern: "/api/strips",
    handler: async ({ d, body }) => {
      const b = await body<Body>();
      if (typeof b.title !== "string" || !b.title.trim()) return fail(400, "bad_request", "title is required");
      const members = membersFrom(b);
      const info = createStrip(d.paths, { ...editFrom(b), title: b.title }, d.now());
      if (members) {
        d.syncIfStale(0);
        setMembers(d.db, d.paths, info.slug, members);
      }
      d.syncIfStale(0);
      d.onLibraryChanged();
      if (info.cloud === "on") queueMembers(d, info.slug);
      return json(info, 201);
    },
  },
  {
    method: "PATCH",
    pattern: "/api/strips/:slug",
    handler: async ({ d, params, body }) => {
      const b = await body<Body>();
      const members = membersFrom(b);
      const info = updateStrip(d.paths, params.slug!, editFrom(b));
      if (members) {
        d.syncIfStale(0);
        setMembers(d.db, d.paths, info.slug, members);
      }
      d.syncIfStale(0);
      d.onLibraryChanged();
      if (info.cloud === "on") queueMembers(d, info.slug);
      return json(info);
    },
  },
];
