// @dr DR-27
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createEmbedServer } from "../../src/search/embed-server.ts";
import { sandbox, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

// A stand-in for `lightwell-vision embed-text --serve`: one JSON line in, one vector out; each start writes its pid to a file.
function fakeHelper(body: string): { env: Record<string, string>; pids: () => number[] } {
  const bin = join(sb.root, "fake-vision.sh");
  const pidFile = join(sb.root, "pids");
  writeFileSync(bin, `#!/bin/bash\necho $$ >> "$FAKE_PIDS"\n${body}\n`);
  chmodSync(bin, 0o755);
  writeFileSync(pidFile, "");
  return {
    env: { ...process.env, TASTE_VISION: bin, FAKE_PIDS: pidFile } as Record<string, string>,
    pids: () => readFileSync(pidFile, "utf8").split("\n").filter(Boolean).map(Number),
  };
}
const ECHO = `while IFS= read -r line; do echo '{"data_b64":"AACAPwAAAAA="}'; done`;
const gone = (pid: number) => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

describe("the resident embedding helper's restart", () => {
  test("a helper killed from outside is replaced for the next prompt in under a second", async () => {
    const h = fakeHelper(ECHO);
    const s = createEmbedServer(h.env);
    try {
      expect(await s.embed("first call starts the helper")).not.toBeNull();
      const [first] = h.pids();
      process.kill(first!, "SIGKILL");
      const killedAt = performance.now();
      while (!gone(first!)) await Bun.sleep(5);

      let again: Float32Array | null = null;
      while (!again && performance.now() - killedAt < 2000) {
        again = await s.embed("a prompt after the helper died");
        if (!again) await Bun.sleep(20);
      }
      expect(again).not.toBeNull();
      expect(performance.now() - killedAt).toBeLessThan(1000);
      expect(h.pids()).toHaveLength(2);
    } finally {
      s.close();
    }
  });

  test("a helper that dies at start is not started again on every prompt", async () => {
    const h = fakeHelper("exit 1");
    const s = createEmbedServer(h.env);
    try {
      const t0 = performance.now();
      while (performance.now() - t0 < 600) {
        expect(await s.embed("another prompt")).toBeNull();
        await Bun.sleep(15);
      }
      expect(h.pids().length).toBeGreaterThanOrEqual(1);
      expect(h.pids().length).toBeLessThanOrEqual(3);
    } finally {
      s.close();
    }
  });

  test("after the idle stop the next prompt starts a fresh helper, and the old one is gone", async () => {
    const h = fakeHelper(ECHO);
    const s = createEmbedServer(h.env, 50);
    try {
      expect(await s.embed("before the idle stop")).not.toBeNull();
      const [first] = h.pids();
      await Bun.sleep(700);
      expect(gone(first!)).toBe(true);
      expect(await s.embed("after the idle stop")).not.toBeNull();
      expect(h.pids()).toHaveLength(2);
    } finally {
      s.close();
    }
  });
});
