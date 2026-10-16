// @dr DR-11
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isInside, resolvePaths, setHomeOverride } from "../../src/core/paths.ts";

afterEach(() => setHomeOverride(null));

describe("resolvePaths", () => {
  test("defaults follow PRD 5.3", () => {
    const h = homedir();
    const p = resolvePaths({});
    expect(p.library).toBe(join(h, "Taste"));
    expect(p.state).toBe(join(h, "Library", "Application Support", "Lightwell"));
    expect(p.cache).toBe(join(h, "Library", "Caches", "Lightwell"));
    expect(p.logs).toBe(join(h, "Library", "Logs", "Lightwell"));
  });

  test("environment overrides win and are not realpath'd", () => {
    const p = resolvePaths({ TASTE_HOME: "/var/x/lib", TASTE_STATE: "/var/x/state", TASTE_CACHE: "/var/x/cache", TASTE_LOGS: "/var/x/logs" });
    expect(p).toEqual({ library: "/var/x/lib", state: "/var/x/state", cache: "/var/x/cache", logs: "/var/x/logs" });
  });

  test("--home beats TASTE_HOME", () => {
    setHomeOverride("/tmp/other-lib");
    expect(resolvePaths({ TASTE_HOME: "/var/x/lib" }).library).toBe("/tmp/other-lib");
  });

  test("tilde is expanded", () => {
    expect(resolvePaths({ TASTE_HOME: "~/MyTaste" }).library).toBe(join(homedir(), "MyTaste"));
  });

  test("config.json library is used only when nothing else sets it", () => {
    const state = mkdtempSync(join(process.env.LW_SANDBOX_ROOT || tmpdir(), "lw-paths-"));
    try {
      mkdirSync(state, { recursive: true });
      writeFileSync(join(state, "config.json"), JSON.stringify({ library: "/data/refs" }));
      expect(resolvePaths({ TASTE_STATE: state }).library).toBe("/data/refs");
      expect(resolvePaths({ TASTE_STATE: state, TASTE_HOME: "/elsewhere" }).library).toBe("/elsewhere");
    } finally {
      rmSync(state, { recursive: true, force: true });
    }
  });

  test("a sandbox keeps state, cache and logs outside the library", () => {
    const p = resolvePaths({ TASTE_HOME: "/s/lib", TASTE_STATE: "/s/state", TASTE_CACHE: "/s/cache", TASTE_LOGS: "/s/logs" });
    expect(isInside(p.cache, p.library)).toBe(false);
    expect(isInside(p.state, p.library)).toBe(false);
    expect(isInside("/s/lib/frames", p.library)).toBe(true);
    expect(isInside("/s/library2", "/s/lib")).toBe(false);
  });
});
