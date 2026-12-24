import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { loadConfig } from "./config.ts";
import { CliError, EXIT } from "./errors.ts";
import { parseFrameText, serializeFrame, titleBody } from "./frame.ts";
import { copyFileFast, sha256Bytes, sha256File, writeFileAtomic, writeFileExclusive } from "./fsutil.ts";
import { frameSlug, isoLocal, localHHMM, makeId, ulid } from "./ids.ts";
import { ensureLibrary, frameRel } from "./library.ts";
import { withPathLock } from "./lock.ts";
import { assetsDir, framesDir, recentPath, type Paths } from "./paths.ts";
import { CAPTURED_VIA, ENRICH_VERSION, type CapturedVia, type FM, type FrameType } from "./schema.ts";

const DEDUPE_WINDOW_MS = 5 * 60 * 1000;
const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "heic", "heif", "tif", "tiff", "bmp", "svg"]);
const VIDEO_EXT = new Set(["mp4", "mov", "m4v", "webm", "mkv", "avi"]);
const AUDIO_EXT = new Set(["m4a", "mp3", "wav", "aac", "aiff", "aif", "flac", "ogg", "opus", "caf"]);
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|twitch\.tv|dailymotion\.com)$/i;

export interface IngestInput {
  kind: "file" | "url" | "text";
  path?: string;
  bytes?: Uint8Array;
  ext?: string;
  // Original file name when the bytes or path no longer carry it (queue replays, uploads).
  name?: string;
  url?: string;
  text?: string;
  title?: string;
  note?: string;
  for?: string;
  via?: CapturedVia;
  source?: { app?: string; context?: string };
  capturedAt?: Date;
}

export interface IngestOptions {
  now?: Date;
  dedupe?: boolean;
}

export interface IngestResult {
  uid: string;
  id: string;
  rel: string;
  path: string;
  state: string;
  type: FrameType;
  title: string;
  duplicate: boolean;
  mtimeMs: number;
}

interface LedgerEntry {
  k: string;
  uid: string;
  id: string;
  at: number;
}

export function parseVia(v: string | undefined): CapturedVia {
  if (v === undefined) return "cli";
  if (!(CAPTURED_VIA as readonly string[]).includes(v)) throw new CliError(EXIT.usage, `--via must be one of ${CAPTURED_VIA.join(", ")}`);
  return v as CapturedVia;
}

function readLedger(paths: Paths, now: number): LedgerEntry[] {
  try {
    const raw: unknown = JSON.parse(readFileSync(recentPath(paths), "utf8"));
    if (Array.isArray(raw)) return (raw as LedgerEntry[]).filter((e) => typeof e?.k === "string" && now - e.at < DEDUPE_WINDOW_MS);
  } catch {
    /* no ledger yet */
  }
  return [];
}

function writeLedger(paths: Paths, entries: LedgerEntry[]): void {
  try {
    mkdirSync(paths.state, { recursive: true });
    writeFileAtomic(recentPath(paths), JSON.stringify(entries));
  } catch {
    /* dedupe is best effort */
  }
}

export function normalizeUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new CliError(EXIT.usage, `not a valid URL: ${raw}`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new CliError(EXIT.usage, `only http and https URLs can be kept: ${raw}`);
  u.hash = "";
  return u.toString();
}

export function typeForFile(name: string, via: CapturedVia): FrameType {
  const ext = extname(name).slice(1).toLowerCase();
  if (IMAGE_EXT.has(ext)) return via === "hotkey" || /^(screenshot|screen shot|cleanshot)\b/i.test(basename(name)) ? "screenshot" : "image";
  if (VIDEO_EXT.has(ext)) return "video";
  if (AUDIO_EXT.has(ext)) return "audio";
  return "file";
}

function wordBoundaryCut(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.5 ? cut.slice(0, sp) : cut).trim();
}

export function titleFromFilename(name: string): string {
  const stem = basename(name, extname(name));
  return stem.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
}

export function titleFromText(text: string): string {
  const first = text.split("\n").find((l) => l.trim() !== "") ?? "";
  return wordBoundaryCut(first.replace(/\s+/g, " ").trim(), 60);
}

export function titleFromUrl(url: string): string {
  const u = new URL(url);
  const path = u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "");
  return wordBoundaryCut(`${u.hostname.replace(/^www\./, "")}${decodeURIComponentSafe(path)}`, 80);
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function safeExt(name: string): string {
  const ext = extname(name).slice(1).toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : "";
}

export function sniffImageExt(b: Uint8Array): string | null {
  const eq = (sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
  if (eq([0x89, 0x50, 0x4e, 0x47])) return "png";
  if (eq([0xff, 0xd8, 0xff])) return "jpg";
  if (eq([0x47, 0x49, 0x46, 0x38])) return "gif";
  if (eq([0x52, 0x49, 0x46, 0x46]) && eq([0x57, 0x45, 0x42, 0x50], 8)) return "webp";
  return null;
}

function clip(s: string | undefined, max: number): string | undefined {
  const t = s?.trim();
  return t ? t.slice(0, max) : undefined;
}

// The owner's standing opt-in (Settings, "every new image and video"). Frames already in the library are never switched on by it.
function startsInCloud(paths: Paths, type: FrameType): boolean {
  if (type !== "image" && type !== "screenshot" && type !== "video") return false;
  const { cloud } = loadConfig(paths).config;
  return cloud.enabled && cloud.auto;
}

// Capturing is a file write. Everything else (thumbnails, text, palette) happens later.
export function ingest(paths: Paths, input: IngestInput, opts: IngestOptions = {}): IngestResult {
  const now = opts.now ?? new Date();
  const via = input.via ?? "cli";
  const captured = input.capturedAt ?? now;
  ensureLibrary(paths);

  let key: string;
  let type: FrameType;
  let autoTitle: string;
  let ext = "";
  let sourceUrl: string | null = null;
  let srcPath: string | null = null;
  let bodyText: string | undefined;

  if (input.kind === "file") {
    if (input.bytes) {
      key = `sha:${sha256Bytes(input.bytes)}`;
      ext = input.ext ?? "bin";
      type = typeForFile(input.name ?? `x.${ext}`, via);
      autoTitle = input.name ? titleFromFilename(input.name) : "pasted image";
    } else {
      const p = input.path!;
      let st;
      try {
        st = statSync(p);
      } catch {
        throw new CliError(EXIT.notFound, `no such file: ${p}`);
      }
      if (!st.isFile()) throw new CliError(EXIT.usage, `${p} is not a file (use \`taste import\` for folders)`);
      srcPath = p;
      key = `sha:${sha256File(p)}`;
      ext = safeExt(p);
      type = typeForFile(input.name ?? p, via);
      autoTitle = titleFromFilename(input.name ?? p);
    }
  } else if (input.kind === "url") {
    sourceUrl = normalizeUrl(input.url!);
    key = `url:${sourceUrl}`;
    type = VIDEO_HOSTS.test(new URL(sourceUrl).hostname) ? "video" : "page";
    autoTitle = titleFromUrl(sourceUrl);
  } else {
    bodyText = input.text ?? "";
    if (bodyText.trim() === "") throw new CliError(EXIT.usage, "nothing to keep: the text is empty");
    key = `sha:${sha256Bytes(bodyText)}`;
    type = "text";
    autoTitle = titleFromText(bodyText);
  }

  const nowMs = now.getTime();
  // The ledger read, the duplicate check, the frame write and the ledger append are one step, or simultaneous captures of one file all miss each other.
  return withPathLock(recentPath(paths), (): IngestResult => {
    const ledger = readLedger(paths, nowMs);
    if (opts.dedupe !== false) {
      const hit = ledger.find((e) => e.k === key && existsSync(join(framesDir(paths), `${e.id}.md`)));
      if (hit) {
        const rel = frameRel(hit.id);
        const path = join(paths.library, rel);
        try {
          const { fm } = parseFrameText(readFileSync(path, "utf8"));
          return { uid: hit.uid, id: hit.id, rel, path, state: fm.state, type: fm.type, title: fm.title, duplicate: true, mtimeMs: statSync(path).mtimeMs };
        } catch {
          /* an unreadable earlier frame is not a reason to drop this capture */
        }
      }
    }

    const ownerTitle = clip(input.title, 120);
    const title = ownerTitle ?? (clip(autoTitle, 120) || `${type} ${localHHMM(captured)}`);
    const slug = frameSlug(title, type, captured);
    const uid = ulid(nowMs);

    const fm: FM = {
      lightwell: 1,
      uid,
      title,
      title_by: ownerTitle ? "owner" : "auto",
      type,
      state: "latent",
      captured_at: isoLocal(captured),
      captured_via: via,
      source: { url: sourceUrl, app: clip(input.source?.app, 120) ?? null, context: clip(input.source?.context, 300) ?? null },
    };
    const note = clip(input.note, 2000);
    if (note) fm.note = note;
    const forProject = clip(input.for, 120);
    if (forProject) fm.for = forProject;
    fm.cloud = startsInCloud(paths, type) ? "on" : "off";
    fm.enrich = { version: ENRICH_VERSION, done: false, stages: {} };

    let id = "";
    for (let attempt = 0; attempt < 50; attempt++) {
      id = makeId(captured, slug, (x) => existsSync(join(framesDir(paths), `${x}.md`)) || existsSync(join(assetsDir(paths), x)));
      const assetDir = join(assetsDir(paths), id);
      if (input.kind === "file") {
        try {
          mkdirSync(assetDir);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "EEXIST") continue;
          throw e;
        }
        const original = join(assetDir, ext ? `original.${ext}` : "original");
        try {
          if (input.bytes) writeFileSync(original, input.bytes);
          else copyFileFast(srcPath!, original);
        } catch (e) {
          rmSync(assetDir, { recursive: true, force: true });
          throw e;
        }
        fm.assets = { original: `assets/${id}/${basename(original)}`, thumb: null, extra: [], full_media: false };
      }
      const text = serializeFrame(fm, titleBody(title, bodyText));
      if (writeFileExclusive(join(framesDir(paths), `${id}.md`), text)) break;
      if (input.kind === "file") rmSync(join(assetsDir(paths), id), { recursive: true, force: true });
      id = "";
    }
    if (!id) throw new CliError(EXIT.error, "could not allocate a frame id");

    const rel = frameRel(id);
    const path = join(paths.library, rel);
    ledger.push({ k: key, uid, id, at: nowMs });
    writeLedger(paths, ledger);
    return { uid, id, rel, path, state: "latent", type, title, duplicate: false, mtimeMs: statSync(path).mtimeMs };
  });
}
