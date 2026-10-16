import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findTool } from "../../core/tools.ts";
import type { FM } from "../../core/schema.ts";
import { NetDenied, countCall, netDenied, netGet } from "../../net/fetch.ts";
import { CAPS, capText } from "../body.ts";
import { Skip, isImageFrame, originalPath, type StageContext, type StageDef, type StageOutput } from "../context.ts";
import type { BodyParts } from "../../core/frame.ts";
import { json, run } from "../tools.ts";

const IMAGE_MIME = /^image\/(png|jpe?g|gif|webp|avif|heic|heif|bmp|tiff?)/i;
const clip = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

interface PageInfo {
  title: string | null;
  site: string | null;
  imageUrl: string | null;
  excerpt: string;
}

export function parseHtml(html: string, baseUrl: string): Promise<PageInfo> {
  return import("linkedom").then(async ({ parseHTML }) => {
    const { document } = parseHTML(html);
    const meta = (key: string): string | null => {
      for (const attr of ["property", "name"]) {
        const el = document.querySelector(`meta[${attr}="${key}"]`);
        const v = el?.getAttribute("content");
        if (v && v.trim()) return v.trim();
      }
      return null;
    };
    const ogImage = meta("og:image") ?? meta("twitter:image");
    let imageUrl: string | null = null;
    if (ogImage) {
      try {
        const u = new URL(ogImage, baseUrl);
        if (u.protocol === "http:" || u.protocol === "https:") imageUrl = u.toString();
      } catch {
        /* a broken og:image is ignored */
      }
    }
    const titleTag = document.querySelector("title")?.textContent?.trim() || null;
    let excerpt = "";
    let readabilityTitle: string | null = null;
    try {
      const { Readability } = await import("@mozilla/readability");
      const article = new Readability(document as never).parse();
      excerpt = article?.textContent ?? "";
      readabilityTitle = article?.title?.trim() || null;
    } catch {
      /* some pages defeat reader mode; the title and image still count */
    }
    if (!excerpt.trim()) excerpt = document.body?.textContent ?? "";
    return {
      title: meta("og:title") ?? titleTag ?? readabilityTitle,
      site: meta("og:site_name"),
      imageUrl,
      excerpt: capText(excerpt.replace(/[ \t\r\f\v]+/g, " ").replace(/\s*\n\s*/g, " "), CAPS.page),
    };
  });
}

// Auto captions roll: each cue repeats the previous line. Keep every distinct line once, in order.
export function captionsToText(vtt: string): string {
  const out: string[] = [];
  for (const raw of vtt.split(/\r?\n/)) {
    const line = raw.replace(/<[^>]+>/g, "").trim();
    if (!line || line === "WEBVTT" || /^(NOTE|Kind:|Language:)/.test(line) || /-->/.test(line) || /^\d+$/.test(line)) continue;
    if (out[out.length - 1] === line) continue;
    if (out.includes(line)) continue;
    out.push(line);
  }
  return out.join(" ");
}

function writeTmp(ctx: { tmpDir: string }, name: string, data: Uint8Array | string): void {
  mkdirSync(ctx.tmpDir, { recursive: true });
  writeFileSync(join(ctx.tmpDir, name), data);
}

function metaPatch(fm: FM, title: string | null, site: string | null): FM {
  const patch: FM = {};
  if (title) {
    patch.title = clip(title, 120);
    patch.title_by = "auto";
  }
  patch.source = { url: fm.source?.url ?? null, app: site ? clip(site, 120) : fm.source?.app ?? null, context: fm.source?.context ?? null };
  return patch;
}

async function viaYtDlp(ctx: StageContext, ytdlp: string): Promise<StageOutput> {
  countCall(ctx.net, "meta");
  const out = join(ctx.tmpDir, "ytdlp");
  mkdirSync(out, { recursive: true });
  const cache = join(ctx.paths.cache, "ytdlp");
  mkdirSync(cache, { recursive: true });
  const r = await run(
    [
      ytdlp, "--skip-download", "--write-info-json", "--write-thumbnail", "--write-subs", "--write-auto-subs", "--sub-langs", "en.*",
      "--no-playlist", "--no-warnings", "--cache-dir", cache, "-o", join(out, "%(id)s.%(ext)s"), String(ctx.fm.source.url),
    ],
    { timeoutMs: 60_000, env: ctx.env },
  );
  if (r.code !== 0) throw new Error(r.timedOut ? "timeout" : `yt-dlp-exit-${r.code}`);
  const files = readdirSync(out);
  const read = (f: string | undefined) => (f ? readFileSync(join(out, f), "utf8") : "");
  const infoFile = files.find((f) => f.endsWith(".info.json"));
  const info = infoFile ? (JSON.parse(read(infoFile)) as Record<string, any>) : {};
  const vtt = files.find((f) => f.endsWith(".vtt"));
  const image = files.find((f) => /\.(jpe?g|png|webp)$/i.test(f));
  if (image) copyFileSync(join(out, image), join(ctx.tmpDir, "og-image"));
  const tags = Array.isArray(info.tags) ? (info.tags as unknown[]).filter((t): t is string => typeof t === "string") : [];
  writeTmp(ctx, "meta.json", JSON.stringify({ ytTags: tags }));
  ctx.scratch.ytTags = tags;
  const transcript = vtt ? capText(captionsToText(read(vtt)), CAPS.transcript) : "";
  return {
    status: "ok",
    patch: metaPatch(ctx.fm, typeof info.title === "string" ? info.title : null, typeof info.uploader === "string" ? info.uploader : null),
    body: (p: BodyParts) => {
      if (transcript) p.transcript = transcript;
    },
  };
}

async function viaPage(ctx: StageContext): Promise<StageOutput> {
  const url = String(ctx.fm.source.url);
  const res = await netGet("meta", url, { counter: ctx.net, env: ctx.env });
  if (res.status >= 400) throw new Error(`http-${res.status}`);
  if (IMAGE_MIME.test(res.contentType)) {
    writeTmp(ctx, "og-image", res.bytes);
    return { status: "ok", patch: metaPatch(ctx.fm, null, null) };
  }
  const html = new TextDecoder("utf-8").decode(res.bytes);
  const info = await parseHtml(html, res.url);
  if (info.imageUrl) {
    try {
      const img = await netGet("meta", info.imageUrl, { counter: ctx.net, env: ctx.env });
      if (img.status < 400 && img.bytes.length > 0) writeTmp(ctx, "og-image", img.bytes);
    } catch (e) {
      if (e instanceof NetDenied) throw e;
      /* a missing preview image does not fail the page */
    }
  }
  return {
    status: "ok",
    patch: metaPatch(ctx.fm, info.title, info.site),
    body: (p: BodyParts) => {
      p.page = info.excerpt;
    },
  };
}

async function viaExif(ctx: StageContext): Promise<StageOutput> {
  const exiftool = findTool("exiftool", ctx.env);
  const file = originalPath(ctx);
  if (!exiftool || !file) return { status: "ok" };
  const r = await run([exiftool, "-json", "-n", "-Title", "-ImageDescription", file], { timeoutMs: 15_000, env: ctx.env });
  if (r.code !== 0) return { status: "ok" };
  try {
    const row = json<Array<Record<string, unknown>>>(r)[0] ?? {};
    const raw = [row.Title, row.ImageDescription].find((v) => typeof v === "string" && v.trim() !== "" && v.length <= 80);
    return { status: "ok", patch: typeof raw === "string" ? metaPatch(ctx.fm, raw, null) : undefined };
  } catch {
    return { status: "ok" };
  }
}

export const meta: StageDef = {
  name: "meta",
  timeoutMs: 60_000,
  uses: [],
  async run(ctx) {
    const url = ctx.fm.source?.url;
    if (typeof url === "string" && url && (ctx.fm.type === "page" || ctx.fm.type === "video")) {
      if (netDenied(ctx.env)) throw new Skip("net-denied");
      try {
        const isVideoHost = ctx.fm.type === "video";
        const ytdlp = isVideoHost ? findTool("yt-dlp", ctx.env) : null;
        if (ytdlp) return await viaYtDlp(ctx, ytdlp);
        const page = await viaPage(ctx);
        return isVideoHost ? { ...page, status: "skip:missing-yt-dlp" } : page;
      } catch (e) {
        if (e instanceof NetDenied) throw new Skip("net-denied");
        throw e;
      }
    }
    if (isImageFrame(ctx.fm)) return viaExif(ctx);
    return { status: "ok" };
  },
};
