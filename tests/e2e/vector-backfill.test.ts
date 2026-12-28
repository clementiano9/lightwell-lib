// @dr DR-11, DR-13, DR-20
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openDb, deleteDb } from "../../src/cache/db.ts";
import { syncCache } from "../../src/cache/indexer.ts";
import { updateFrameFile } from "../../src/core/frame.ts";
import { backfillVectors } from "../../src/enrich/backfill.ts";
import { readEvents } from "../../src/events.ts";
import { pathsOf } from "../daemon-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { VISION, addWait, hasMagick, hasVision, media } from "../enrich-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const FAKE_CLAUDE = join(import.meta.dir, "..", "fixtures", "bin", "fake-claude");

describe("vector backfill", () => {
  test.skipIf(!hasVision || !hasMagick)("a rebuild plus a backfill restores vectors, writes no frame and calls no cloud model", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    // Waiting for the cloud model: a backfill that ran more than the vector step would send it now.
    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ cloud: { enabled: true, provider: "cli" } }));
    updateFrameFile(file, (doc) => void (doc.fm.cloud = "on"));
    const paths = pathsOf(sb);
    deleteDb(paths);
    const db = openDb(paths);
    try {
      syncCache(db, paths);
      const count = () => (db.query("SELECT count(*) AS n FROM vectors WHERE uid = ?").get(uid) as { n: number }).n;
      expect(count()).toBe(0);
      expect((await taste(sb, ["doctor", "--json"])).json().vectors).toEqual({ have: 0, want: 1 });

      const log = join(sb.root, "claude.log");
      const env = { ...sb.env, TASTE_VISION: VISION, TASTE_CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_LOG: log };
      const before = statSync(file).mtimeMs;
      expect(await backfillVectors(paths, db, { env, pauseMs: 0 })).toBe(1);
      expect(count()).toBeGreaterThan(0);
      expect(await backfillVectors(paths, db, { env, pauseMs: 0 })).toBe(0);
      expect(statSync(file).mtimeMs).toBe(before);
      expect(existsSync(log)).toBe(false);
      expect(readEvents(paths).filter((e) => e.e === "net" && e.stage === "cloud")).toEqual([]);
      expect((await taste(sb, ["doctor", "--json"])).json().vectors).toEqual({ have: 1, want: 1 });
    } finally {
      db.close();
    }
  });
});
