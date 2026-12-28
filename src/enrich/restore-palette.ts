// The owner gave the palette back to Lightwell: read it from the image again, now, without running any other stage.
import { basename, join } from "node:path";
import { openDb } from "../cache/db.ts";
import { readFrameFile, splitBody } from "../core/frame.ts";
import { applyDaemonPatch } from "../core/merge.ts";
import type { Paths } from "../core/paths.ts";
import { newCounter } from "../net/fetch.ts";
import type { StageContext } from "./context.ts";
import { palette } from "./stages/palette.ts";

export async function restorePalette(paths: Paths, file: string): Promise<void> {
  const doc = readFrameFile(file);
  const id = basename(file, ".md");
  const db = openDb(paths);
  const ctx: StageContext = {
    paths,
    env: process.env,
    file,
    rel: `frames/${id}.md`,
    id,
    uid: String(doc.fm.uid),
    fm: doc.fm,
    parts: splitBody(doc.body),
    assetDir: join(paths.library, "assets", id),
    tmpDir: join(paths.cache, "tmp", String(doc.fm.uid)),
    scratch: {},
    net: newCounter(),
    db,
  };
  try {
    const out = await palette.run(ctx);
    applyDaemonPatch(file, { palette: out.patch!.palette, palette_names: out.patch!.palette_names });
  } catch {
    /* no image, or no tool to read it: the frame has no palette until it is developed again */
  } finally {
    db.close();
  }
}
