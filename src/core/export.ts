import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { CliError, EXIT } from "./errors.ts";
import { parseFrameText } from "./frame.ts";
import { copyFileFast, sha256File } from "./fsutil.ts";
import { listFrameFiles } from "./library.ts";
import { assetsDir, framesDir, stripsDir, type Paths } from "./paths.ts";
import { VERSION } from "../version.ts";

export interface ManifestEntry {
  kind: "frame" | "asset" | "strip" | "file";
  uid: string | null;
  path: string;
  sha256: string;
}

export interface Manifest {
  lightwell_export: 1;
  created_at: string;
  version: string;
  scope: string;
  entries: ManifestEntry[];
}

export interface ExportResult {
  out: string;
  scope: string;
  frames: number;
  files: number;
  bytes: number;
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  const visit = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name.startsWith(".")) continue;
      const full = join(d, e.name);
      if (e.isDirectory()) visit(full);
      else if (e.isFile()) out.push(full);
    }
  };
  if (existsSync(dir)) visit(dir);
  return out;
}

export function defaultExportName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `lightwell-export-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.zip`;
}

// Zips frames, assets, strips and a manifest (uid, path, sha256) with `ditto`. INDEX.md is derived and left out.
export function exportLibrary(paths: Paths, opts: { out?: string; strip?: string; cwd?: string; now?: Date } = {}): ExportResult {
  const now = opts.now ?? new Date();
  const cwd = opts.cwd ?? process.cwd();
  const out = resolve(cwd, opts.out ?? defaultExportName(now));
  if (existsSync(out)) throw new CliError(EXIT.conflict, `${out} already exists`);
  if (!Bun.which("ditto")) throw new CliError(EXIT.toolMissing, "ditto is required for export");

  const staging = join(paths.cache, "tmp", `export-${process.pid}-${Date.now().toString(36)}`);
  mkdirSync(staging, { recursive: true });
  const entries: ManifestEntry[] = [];
  let bytes = 0;
  const stage = (srcAbs: string, kind: ManifestEntry["kind"], uid: string | null) => {
    const rel = relative(paths.library, srcAbs);
    const dst = join(staging, rel);
    mkdirSync(dirname(dst), { recursive: true });
    try {
      copyFileFast(srcAbs, dst);
    } catch {
      copyFileSync(srcAbs, dst);
    }
    bytes += statSync(dst).size;
    entries.push({ kind, uid, path: rel, sha256: sha256File(dst) });
  };

  try {
    let frames = 0;
    for (const name of listFrameFiles(paths)) {
      const file = join(framesDir(paths), name);
      let fm;
      try {
        fm = parseFrameText(readFileSync(file, "utf8")).fm;
      } catch {
        continue;
      }
      if (typeof fm.uid !== "string") continue;
      if (opts.strip && !(Array.isArray(fm.strips) && fm.strips.includes(opts.strip))) continue;
      stage(file, "frame", fm.uid);
      frames++;
      for (const a of walkFiles(join(assetsDir(paths), name.slice(0, -3)))) stage(a, "asset", fm.uid);
    }
    if (opts.strip) {
      const f = join(stripsDir(paths), `${opts.strip}.md`);
      if (!existsSync(f)) throw new CliError(EXIT.notFound, `no strip named '${opts.strip}'`);
      stage(f, "strip", null);
    } else {
      for (const f of walkFiles(stripsDir(paths))) stage(f, "strip", null);
      for (const f of walkFiles(join(paths.library, "sheets"))) stage(f, "file", null);
      for (const n of ["README.md", "PATCH.md"]) if (existsSync(join(paths.library, n))) stage(join(paths.library, n), "file", null);
    }
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const manifest: Manifest = {
      lightwell_export: 1,
      created_at: now.toISOString(),
      version: VERSION,
      scope: opts.strip ? `strip:${opts.strip}` : "library",
      entries,
    };
    writeFileSync(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

    mkdirSync(dirname(out), { recursive: true });
    const r = Bun.spawnSync(["ditto", "-c", "-k", "--norsrc", "--noextattr", "--noqtn", "--noacl", staging, out], { stderr: "pipe" });
    if (r.exitCode !== 0) throw new CliError(EXIT.error, `ditto failed: ${r.stderr.toString().trim()}`);
    return { out, scope: manifest.scope, frames, files: entries.length, bytes };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
