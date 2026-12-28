import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { FullMediaError } from "../core/fullmedia-status.ts";
import { readFrameFile } from "../core/frame.ts";
import { applyDaemonPatch } from "../core/merge.ts";
import type { Paths } from "../core/paths.ts";
import { findTool } from "../core/tools.ts";
import { appendEvent } from "../events.ts";
import { NetDenied, countCall, netDenied, netGet, newCounter } from "../net/fetch.ts";
import type { Env } from "./context.ts";
import { parseHtml } from "./stages/meta.ts";
import { run } from "./tools.ts";

const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

// DR-14: media is only downloaded after the owner confirms. A video link gets the video (up to 720 p), a page gets its full-size
// preview image. Frames that came from a file already hold the original, so there is nothing to fetch.
export async function fullMedia(paths: Paths, rel: string, opts: { env?: Env } = {}): Promise<void> {
  const env = opts.env ?? process.env;
  const file = join(paths.library, rel);
  const { fm } = readFrameFile(file);
  const url = fm.source?.url;
  if (fm.assets?.full_media === true || typeof url !== "string" || url === "") return;
  if (netDenied(env)) throw new FullMediaError("offline", "the network is denied (TASTE_NET=deny), so no media can be fetched");

  const id = rel.replace(/^frames\//, "").replace(/\.md$/, "");
  const dir = join(paths.library, "assets", id, "full");
  mkdirSync(dir, { recursive: true });
  const net = newCounter();
  try {
    if (fm.type === "video") {
      const ytdlp = findTool("yt-dlp", env);
      if (!ytdlp) throw new FullMediaError("tool", "yt-dlp is missing, so the video cannot be fetched");
      countCall(net, "full-media");
      const cache = join(paths.cache, "ytdlp");
      mkdirSync(cache, { recursive: true });
      const r = await run(
        [ytdlp, "--no-playlist", "--no-warnings", "-f", "bv*[height<=720]+ba/b[height<=720]/b", "--merge-output-format", "mp4", "--cache-dir", cache, "-o", join(dir, "%(id)s.%(ext)s"), url],
        { timeoutMs: 600_000, env },
      );
      if (r.code !== 0) {
        if (r.timedOut) throw new FullMediaError("timeout", "timeout");
        const empty = /unsupported url|no video|no formats|no media|404/i.test(r.stderr);
        throw new FullMediaError(empty ? "nothing" : "refused", `yt-dlp-exit-${r.code}`);
      }
    } else {
      const page = await netGet("full-media", url, { counter: net, env });
      refuseBadStatus(page.status);
      let imageUrl: string | null = null;
      if (/^image\//i.test(page.contentType)) writeFileSync(join(dir, `image.${IMAGE_EXT[page.contentType.split(";")[0]!.trim()] ?? "bin"}`), page.bytes);
      else imageUrl = (await parseHtml(new TextDecoder().decode(page.bytes), page.url)).imageUrl;
      if (imageUrl) {
        const img = await netGet("full-media", imageUrl, { counter: net, env, maxBytes: 40 * 1024 * 1024 });
        refuseBadStatus(img.status);
        const ext = IMAGE_EXT[img.contentType.split(";")[0]!.trim()] ?? (extname(new URL(imageUrl).pathname).slice(1) || "bin");
        writeFileSync(join(dir, `image.${ext}`), img.bytes);
      }
    }
    if (readdirSync(dir).length === 0) throw new FullMediaError("nothing", "nothing was fetched");
  } catch (e) {
    // A partial download must not pass for the media on the next try.
    rmSync(dir, { recursive: true, force: true });
    if (e instanceof FullMediaError) throw e;
    if (e instanceof NetDenied) throw new FullMediaError("offline", e.message);
    if ((e as Error).message === "timeout") throw new FullMediaError("timeout", "timeout");
    throw e;
  } finally {
    if (net.total) appendEvent(paths, "net", { stage: "full-media", count: net.total, uid: fm.uid });
  }
  applyDaemonPatch(file, { assets: { ...fm.assets, original: fm.assets?.original ?? null, thumb: fm.assets?.thumb ?? null, extra: fm.assets?.extra ?? [], full_media: true } });
  appendEvent(paths, "full_media", { uid: fm.uid, type: fm.type });
}

function refuseBadStatus(status: number): void {
  if (status === 404 || status === 410) throw new FullMediaError("nothing", `http-${status}`);
  if (status >= 400) throw new FullMediaError("refused", `http-${status}`);
}
