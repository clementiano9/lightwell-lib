import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { FM } from "../../core/schema.ts";
import { findTool } from "../../core/tools.ts";
import { Skip, isImageFrame, isVideoFile, originalPath, type StageContext, type StageDef, type StageOutput } from "../context.ts";
import { ToolMissing, run } from "../tools.ts";

const MAX_SIDE = 640;
const NEEDS_SIPS = new Set([".avif", ".heic", ".heif"]);

// Drops the JPEG segments that can carry personal data (EXIF and XMP with GPS, IPTC, comments); keeps the colour profile.
export function stripJpegMetadata(b: Uint8Array): Uint8Array {
  if (b[0] !== 0xff || b[1] !== 0xd8) return b;
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= b.length && b[at] === 0xff && b[at + 1] !== 0xda) {
    const marker = b[at + 1]!;
    const end = at + 2 + ((b[at + 2]! << 8) | b[at + 3]!);
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) keep.push(b.subarray(at, end));
    at = end;
  }
  keep.push(b.subarray(at));
  const out = new Uint8Array(keep.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of keep) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

async function sipsThumb(sips: string, src: string, dst: string, ctx: StageContext): Promise<void> {
  const r = await run([sips, "-s", "format", "jpeg", "-s", "formatOptions", "82", "-Z", String(MAX_SIDE), src, "--out", dst], { timeoutMs: 30_000, env: ctx.env });
  if (r.code !== 0 || !existsSync(dst)) throw new Error(`sips-exit-${r.code}`);
  writeFileSync(dst, stripJpegMetadata(readFileSync(dst)));
}

async function magickThumb(magick: string, src: string, dst: string, ctx: StageContext): Promise<void> {
  const r = await run(
    [magick, `${src}[0]`, "-auto-orient", "-background", "white", "-alpha", "remove", "-alpha", "off", "-colorspace", "sRGB", "-strip", "-resize", `${MAX_SIDE}x${MAX_SIDE}>`, "-quality", "82", `jpg:${dst}`],
    { timeoutMs: 30_000, env: ctx.env },
  );
  if (r.code !== 0 || !existsSync(dst)) throw new Error(`magick-exit-${r.code}`);
}

async function imageThumb(ctx: StageContext, src: string, dst: string): Promise<void> {
  const magick = findTool("magick", ctx.env);
  const sips = findTool("sips", ctx.env);
  if (NEEDS_SIPS.has(extname(src).toLowerCase())) {
    if (!sips) throw new ToolMissing("sips");
    return sipsThumb(sips, src, dst, ctx);
  }
  if (magick) return magickThumb(magick, src, dst, ctx);
  if (sips) return sipsThumb(sips, src, dst, ctx);
  throw new ToolMissing("magick");
}

async function videoDuration(ffmpeg: string, src: string, ctx: StageContext): Promise<number> {
  const r = await run([ffmpeg, "-hide_banner", "-i", src], { timeoutMs: 15_000, env: ctx.env });
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

const SCALE = `scale='min(${MAX_SIDE},iw)':-2`;

async function videoThumbs(ctx: StageContext, src: string, dir: string): Promise<string[]> {
  const ffmpeg = findTool("ffmpeg", ctx.env);
  if (!ffmpeg) throw new ToolMissing("ffmpeg");
  const frame = async (at: number, out: string) => {
    const r = await run([ffmpeg, "-y", "-v", "error", "-ss", String(at), "-i", src, "-frames:v", "1", "-vf", SCALE, "-q:v", "3", out], { timeoutMs: 30_000, env: ctx.env });
    return r.code === 0 && existsSync(out);
  };
  const thumb = join(dir, "thumb.jpg");
  if (!(await frame(1, thumb)) && !(await frame(0, thumb))) throw new Error("ffmpeg-no-frame");
  for (const f of readdirSync(dir)) if (/^key-\d+\.jpg$/.test(f)) rmSync(join(dir, f));
  await run(
    [ffmpeg, "-y", "-v", "error", "-i", src, "-vf", `select='gt(scene,0.4)',${SCALE}`, "-fps_mode", "vfr", "-frames:v", "6", "-q:v", "3", join(dir, "key-%02d.jpg")],
    { timeoutMs: 30_000, env: ctx.env },
  );
  const keys = readdirSync(dir).filter((f) => /^key-\d+\.jpg$/.test(f)).sort();
  if (keys.length < 2) {
    const dur = await videoDuration(ffmpeg, src, ctx);
    if (dur > 0) {
      for (const f of keys) rmSync(join(dir, f));
      let n = 0;
      for (const frac of [0.2, 0.5, 0.8]) {
        n++;
        await frame(Math.max(0, dur * frac - 0.04), join(dir, `key-${String(n).padStart(2, "0")}.jpg`));
      }
    }
  }
  return readdirSync(dir).filter((f) => /^key-\d+\.jpg$/.test(f)).sort();
}

export const thumb: StageDef = {
  name: "thumb",
  timeoutMs: 30_000,
  uses: ["meta"],
  scratchFrom: ["meta"],
  async run(ctx): Promise<StageOutput> {
    const dir = ctx.assetDir;
    const dst = join(dir, "thumb.jpg");
    const rel = (f: string) => `assets/${ctx.id}/${f}`;
    let extra: string[] = ctx.fm.assets?.extra ?? [];
    if (isImageFrame(ctx.fm)) {
      const src = originalPath(ctx);
      if (!src) throw new Error("original-missing");
      mkdirSync(dir, { recursive: true });
      await imageThumb(ctx, src, dst);
    } else if (isVideoFile(ctx.fm)) {
      const src = originalPath(ctx);
      if (!src) throw new Error("original-missing");
      mkdirSync(dir, { recursive: true });
      extra = (await videoThumbs(ctx, src, dir)).map(rel);
    } else if (ctx.fm.type === "page" || ctx.fm.type === "video") {
      const og = join(ctx.tmpDir, "og-image");
      if (!existsSync(og)) throw new Skip("no-image");
      mkdirSync(dir, { recursive: true });
      await imageThumb(ctx, og, dst);
    } else {
      throw new Skip("not-visual");
    }
    const assets: FM = { ...(ctx.fm.assets ?? {}), original: ctx.fm.assets?.original ?? null, thumb: rel("thumb.jpg"), extra, full_media: ctx.fm.assets?.full_media ?? false };
    return { status: "ok", patch: { assets } };
  },
};
