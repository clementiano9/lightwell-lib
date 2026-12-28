// DR-11, DR-20: vectors live only in the cache, so a rebuilt cache loses them while every frame still says the stage ran.
// This runs the vector step alone. It never writes a frame file and never runs another stage, above all not the cloud one.
import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { readFrameFile, splitBody } from "../core/frame.ts";
import { framesDir, type Paths } from "../core/paths.ts";
import { hasWantedVectors, wantsVectors } from "../core/vector-need.ts";
import { newCounter } from "../net/fetch.ts";
import type { Env, StageContext } from "./context.ts";
import { vector } from "./stages/vector.ts";
import { ToolMissing } from "./tools.ts";

const PAUSE_MS = 250;

export interface BackfillOptions {
  env?: Env;
  pauseMs?: number;
  stopped?: () => boolean;
  lock?: (fn: () => Promise<void>) => Promise<void>;
}

// Returns how many frames got their vectors back.
export async function backfillVectors(paths: Paths, db: Database, opts: BackfillOptions = {}): Promise<number> {
  const env = opts.env ?? process.env;
  const stopped = opts.stopped ?? (() => false);
  const rows = db.query("SELECT uid, id, path FROM frames ORDER BY captured_at DESC, uid DESC").all() as Array<{ uid: string; id: string; path: string }>;
  let done = 0;
  for (const r of rows) {
    if (stopped()) break;
    const file = join(framesDir(paths), `${r.id}.md`);
    let doc;
    try {
      doc = readFrameFile(file);
    } catch {
      continue;
    }
    const kinds = new Set((db.query("SELECT kind FROM vectors WHERE uid = ?").all(r.uid) as Array<{ kind: string }>).map((k) => k.kind));
    if (!wantsVectors(doc.fm) || hasWantedVectors(doc.fm, kinds)) continue;
    const ctx: StageContext = {
      paths,
      env,
      file,
      rel: r.path,
      id: r.id,
      uid: r.uid,
      fm: doc.fm,
      parts: splitBody(doc.body),
      assetDir: join(paths.library, "assets", r.id),
      tmpDir: join(paths.cache, "tmp", r.uid),
      scratch: {},
      net: newCounter(),
      db,
    };
    try {
      const run = async () => {
        if (!stopped()) await vector.run(ctx);
      };
      await (opts.lock ? opts.lock(run) : run());
      done++;
    } catch (e) {
      // Without the helper no frame can be done.
      if (e instanceof ToolMissing) break;
    }
    if (!stopped()) await Bun.sleep(opts.pauseMs ?? PAUSE_MS);
  }
  return done;
}
