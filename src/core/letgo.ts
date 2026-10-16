import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CliError, EXIT } from "./errors.ts";
import { parseFrameText } from "./frame.ts";
import { assetsDir, framesDir, letGoDir, type Paths } from "./paths.ts";
import type { FM } from "./schema.ts";

const MARKER = ".let-go-at";
export const RETENTION_CHOICES = [7, 30, 90] as const;

// let-go/<id>/<id>.md plus let-go/<id>/assets/ : the frame and its files, kept for the retention period.
export function letGo(paths: Paths, id: string, now = new Date()): string {
  const src = join(framesDir(paths), `${id}.md`);
  if (!existsSync(src)) throw new CliError(EXIT.notFound, `no frame ${id}`);
  const root = letGoDir(paths);
  mkdirSync(root, { recursive: true });
  let dest = join(root, id);
  for (let n = 2; existsSync(dest); n++) dest = join(root, `${id}-${n}`);
  mkdirSync(dest);
  const assets = join(assetsDir(paths), id);
  const hasAssets = existsSync(assets);
  try {
    if (hasAssets) renameSync(assets, join(dest, "assets"));
    renameSync(src, join(dest, `${id}.md`));
  } catch (e) {
    if (hasAssets && existsSync(join(dest, "assets")) && !existsSync(assets)) renameSync(join(dest, "assets"), assets);
    rmSync(dest, { recursive: true, force: true });
    throw e;
  }
  writeFileSync(join(dest, MARKER), now.toISOString());
  return dest;
}

export interface LetGoEntry {
  dir: string;
  id: string;
  uid: string | null;
  at: Date;
}

export function listLetGo(paths: Paths): LetGoEntry[] {
  const root = letGoDir(paths);
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  const out: LetGoEntry[] = [];
  for (const n of names) {
    const dir = join(root, n);
    let st;
    try {
      st = statSync(dir);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    const file = readdirSync(dir).find((f) => f.endsWith(".md") && !f.startsWith("."));
    let uid: string | null = null;
    if (file) {
      try {
        uid = (parseFrameText(readFileSync(join(dir, file), "utf8")).fm as FM).uid ?? null;
      } catch {
        /* a damaged frame is still purged on time */
      }
    }
    let at = new Date(st.mtimeMs);
    try {
      at = new Date(readFileSync(join(dir, MARKER), "utf8").trim());
      if (Number.isNaN(at.getTime())) at = new Date(st.mtimeMs);
    } catch {
      /* no marker: the folder's own date */
    }
    out.push({ dir, id: file ? file.replace(/\.md$/, "") : n, uid, at });
  }
  return out;
}

// Puts a let-go frame back where it was. Refuses if a new frame has taken the id meanwhile.
export function restoreFrame(paths: Paths, ref: string): { id: string; rel: string } {
  const entry = listLetGo(paths).find((e) => e.uid === ref || e.id === ref);
  if (!entry) throw new CliError(EXIT.notFound, `nothing to restore for ${ref}`);
  const target = join(framesDir(paths), `${entry.id}.md`);
  if (existsSync(target) || existsSync(join(assetsDir(paths), entry.id))) throw new CliError(EXIT.conflict, `${entry.id} is in use again; cannot restore`);
  const assets = join(entry.dir, "assets");
  if (existsSync(assets)) renameSync(assets, join(assetsDir(paths), entry.id));
  renameSync(join(entry.dir, `${entry.id}.md`), target);
  rmSync(entry.dir, { recursive: true, force: true });
  return { id: entry.id, rel: `frames/${entry.id}.md` };
}

// Retention is a setting of 7, 30 or 90 days (config.json `letgo_days`), 30 by default.
export function retentionDays(paths: Paths): number {
  try {
    const raw = JSON.parse(readFileSync(join(paths.state, "config.json"), "utf8")) as { letgo_days?: unknown };
    if (typeof raw.letgo_days === "number" && (RETENTION_CHOICES as readonly number[]).includes(raw.letgo_days)) return raw.letgo_days;
  } catch {
    /* default */
  }
  return 30;
}

export function purgeLetGo(paths: Paths, now: Date, days = retentionDays(paths)): number {
  let purged = 0;
  const cutoff = now.getTime() - days * 86_400_000;
  for (const e of listLetGo(paths)) {
    if (e.at.getTime() <= cutoff) {
      rmSync(e.dir, { recursive: true, force: true });
      purged++;
    }
  }
  return purged;
}
