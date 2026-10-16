import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serializeFrame } from "../src/core/frame.ts";
import { isoLocal, makeId, slugify, ulid } from "../src/core/ids.ts";
import type { FM } from "../src/core/schema.ts";
import type { Paths } from "../src/core/paths.ts";

export interface Seeded {
  uid: string;
  id: string;
  rel: string;
  file: string;
}

export interface SeedOptions {
  title?: string;
  daysAgo?: number;
  fm?: FM;
  body?: string;
  thumb?: boolean;
}

// Writes a valid, already developed frame straight to disk, with whatever metadata a test wants on it.
export function seedFrame(paths: Paths, opts: SeedOptions = {}): Seeded {
  const when = new Date(Date.now() - (opts.daysAgo ?? 0) * 86_400_000);
  const title = opts.title ?? "seeded frame";
  const id = makeId(when, slugify(title) || "frame", (x) => x.length === 0);
  const unique = `${id}-${ulid().slice(-6).toLowerCase()}`;
  const uid = ulid(when.getTime());
  const fm: FM = {
    lightwell: 1,
    uid,
    title,
    title_by: "auto",
    type: "image",
    state: "fixed",
    captured_at: isoLocal(when),
    captured_via: "cli",
    source: { url: null, app: null, context: null },
    cloud: "off",
    enrich: { version: 1, done: true, stages: {} },
    ...opts.fm,
  };
  mkdirSync(join(paths.library, "frames"), { recursive: true });
  const file = join(paths.library, "frames", `${unique}.md`);
  writeFileSync(file, serializeFrame(fm, opts.body ?? `# ${title}\n`));
  if (opts.thumb) {
    mkdirSync(join(paths.library, "assets", unique), { recursive: true });
    writeFileSync(join(paths.library, "assets", unique, "thumb.jpg"), Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64"));
  }
  return { uid, id: unique, rel: `frames/${unique}.md`, file };
}
