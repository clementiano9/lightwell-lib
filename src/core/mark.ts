import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { IngestResult } from "./ingest.ts";
import { KEPT_LABEL } from "./labels.ts";
import { assetsDir, type Paths } from "./paths.ts";

// What a client shows after a capture (DR-08). The thumbnail is a small grey JPEG, or null when nothing has pixels.
export interface Mark {
  label: string;
  ledge: "fresh";
  thumb_data_url: string | null;
}

export const ALREADY_KEPT_LABEL = "already kept";
const MAX_DATA_URL = 33_000;
const GRAY_PROFILE = "/System/Library/ColorSync/Profiles/Generic Gray Profile.icc";
const PIXEL_TYPES = new Set(["image", "screenshot"]);

function originalOf(paths: Paths, id: string): string | null {
  try {
    const name = readdirSync(join(assetsDir(paths), id)).find((n) => n.startsWith("original"));
    return name ? join(assetsDir(paths), id, name) : null;
  } catch {
    return null;
  }
}

const sipsArgs = (src: string, out: string, withProfile: boolean): string[] => [
  "sips", "-Z", "96", "-s", "format", "jpeg", "-s", "formatOptions", "55", ...(withProfile ? ["-m", GRAY_PROFILE] : []), src, "--out", out,
];

function finish(out: string): string | null {
  const url = `data:image/jpeg;base64,${readFileSync(out).toString("base64")}`;
  return url.length < MAX_DATA_URL ? url : null;
}

const tmpTarget = (paths: Paths): string => {
  const dir = join(paths.cache, "tmp");
  mkdirSync(dir, { recursive: true });
  return join(dir, `mark-${randomBytes(4).toString("hex")}.jpg`);
};

export function thumbDataUrl(paths: Paths, src: string): string | null {
  let out = "";
  try {
    out = tmpTarget(paths);
    for (const withProfile of [true, false]) {
      const p = Bun.spawnSync(sipsArgs(src, out, withProfile), { stdout: "ignore", stderr: "ignore", timeout: 3000 });
      if (p.exitCode === 0) return finish(out);
    }
    return null;
  } catch {
    return null;
  } finally {
    if (out) rmSync(out, { force: true });
  }
}

// Same result without blocking the daemon's event loop while sips runs.
export async function thumbDataUrlAsync(paths: Paths, src: string): Promise<string | null> {
  let out = "";
  try {
    out = tmpTarget(paths);
    for (const withProfile of [true, false]) {
      const p = Bun.spawn(sipsArgs(src, out, withProfile), { stdout: "ignore", stderr: "ignore", timeout: 3000 });
      if ((await p.exited) === 0) return finish(out);
    }
    return null;
  } catch {
    return null;
  } finally {
    if (out) rmSync(out, { force: true });
  }
}

type MarkSource = Pick<IngestResult, "id" | "type" | "duplicate">;

const markOf = (r: MarkSource, thumb: string | null): Mark => ({ label: r.duplicate ? ALREADY_KEPT_LABEL : KEPT_LABEL, ledge: "fresh", thumb_data_url: thumb });

export function buildMark(paths: Paths, r: MarkSource): Mark {
  const src = PIXEL_TYPES.has(r.type) ? originalOf(paths, r.id) : null;
  return markOf(r, src ? thumbDataUrl(paths, src) : null);
}

export async function buildMarkAsync(paths: Paths, r: MarkSource): Promise<Mark> {
  const src = PIXEL_TYPES.has(r.type) ? originalOf(paths, r.id) : null;
  return markOf(r, src ? await thumbDataUrlAsync(paths, src) : null);
}
