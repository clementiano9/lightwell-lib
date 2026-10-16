import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { CliError, EXIT } from "./errors.ts";
import { assetsDir, framesDir, inboxDir, sheetsDir, stripsDir, type Paths } from "./paths.ts";
import type { FM } from "./schema.ts";
import { readmeText } from "./index-md.ts";
import { writeFileExclusive } from "./fsutil.ts";

export function ensureLibrary(paths: Paths): void {
  for (const d of [framesDir(paths), assetsDir(paths), stripsDir(paths), sheetsDir(paths), inboxDir(paths)]) mkdirSync(d, { recursive: true });
  const readme = join(paths.library, "README.md");
  if (!existsSync(readme)) writeFileExclusive(readme, readmeText(paths.library));
}

function listMd(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith(".md") && !f.startsWith("."))
      .sort();
  } catch {
    return [];
  }
}

export const listFrameFiles = (p: Paths) => listMd(framesDir(p));
export const listStripFiles = (p: Paths) => listMd(stripsDir(p));

export const frameRel = (id: string) => `frames/${id}.md`;
export const absFrame = (p: Paths, rel: string) => join(p.library, rel);

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export function looksLikeUid(ref: string): boolean {
  return ULID.test(ref);
}

// Finds a frame file by path, id or uid without needing the cache (the cache only speeds up uid lookups).
export function resolveFrameRef(paths: Paths, ref: string, uidLookup?: (uid: string) => string | null): string {
  const notFound = () => new CliError(EXIT.notFound, `no frame matches '${ref}'`);
  if (ref.includes("/") || ref.endsWith(".md")) {
    const candidates = isAbsolute(ref) ? [ref] : [resolve(ref), join(paths.library, ref), join(framesDir(paths), ref)];
    for (const c of candidates) if (existsSync(c)) return c;
    throw notFound();
  }
  const byId = join(framesDir(paths), `${ref}.md`);
  if (existsSync(byId)) return byId;
  if (looksLikeUid(ref)) {
    const rel = uidLookup?.(ref);
    if (rel && existsSync(absFrame(paths, rel))) return absFrame(paths, rel);
    for (const f of listFrameFiles(paths)) {
      const full = join(framesDir(paths), f);
      let head: string;
      try {
        head = readFileSync(full, "utf8").slice(0, 400);
      } catch {
        continue;
      }
      if (head.includes(`uid: ${ref}`)) return full;
    }
  }
  throw notFound();
}

export function frameJson(paths: Paths, file: string, fm: FM, body?: string): Record<string, unknown> {
  const id = file.slice(file.lastIndexOf("/") + 1).replace(/\.md$/, "");
  const out: Record<string, unknown> = { ...fm, id, path: join(paths.library, "frames", `${id}.md`) };
  if (body !== undefined) out.body = body;
  return out;
}

// Same as resolveFrameRef, but uses the cache for uid lookups when it can be opened.
export async function resolveRef(paths: Paths, ref: string): Promise<string> {
  if (!looksLikeUid(ref) || existsSync(join(framesDir(paths), `${ref}.md`))) return resolveFrameRef(paths, ref);
  let db: { close(): void } | null = null;
  try {
    const { openDb } = await import("../cache/db.ts");
    const handle = openDb(paths);
    db = handle;
    return resolveFrameRef(paths, ref, (uid) => (handle.query("SELECT path FROM frames WHERE uid = ?").get(uid) as { path: string } | null)?.path ?? null);
  } catch (e) {
    if (e instanceof CliError) throw e;
    return resolveFrameRef(paths, ref);
  } finally {
    db?.close();
  }
}
