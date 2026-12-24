// @dr DR-22, DR-35
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, loadConfig, parseConfig, saveConfig } from "../../src/core/config.ts";
import type { Paths } from "../../src/core/paths.ts";

describe("config defaults", () => {
  test("match PRD 5.3 and every optional feature ships off", () => {
    expect(DEFAULT_CONFIG).toEqual({
      library: "~/Taste",
      port: 47821,
      hotkeys: { region: "ctrl+cmd+k", clipboard: null },
      phone_inbox: "~/Library/Mobile Documents/com~apple~CloudDocs/Lightwell Inbox",
      phone: { shortcut_url: null },
      digest: { max: 5, min_score: 0.25, store_task_head: true, session_card: true },
      cloud: { enabled: false, auto: false, model: null, provider: "cli" },
      capture: { trash_original: false },
      sweep_weekday: 0,
    });
  });

  test("a partial file merges over the defaults", () => {
    const { config, error } = parseConfig(JSON.stringify({ port: 5000, digest: { max: 6 }, cloud: { enabled: true } }));
    expect(error).toBeNull();
    expect(config.port).toBe(5000);
    expect(config.digest).toEqual({ max: 6, min_score: 0.25, store_task_head: true, session_card: true });
    expect(config.cloud.enabled).toBe(true);
    expect(config.cloud.provider).toBe("cli");
    expect(config.hotkeys.clipboard).toBeNull();
  });

  test("cloud.provider accepts cli or api and falls back to cli on anything else", () => {
    expect(parseConfig(JSON.stringify({ cloud: { provider: "api" } })).config.cloud.provider).toBe("api");
    expect(parseConfig(JSON.stringify({ cloud: { provider: "bedrock" } })).config.cloud.provider).toBe("cli");
  });

  test("phone.shortcut_url merges over its null default and a wrong type falls back", () => {
    expect(parseConfig(JSON.stringify({ phone: { shortcut_url: "https://www.icloud.com/shortcuts/abc" } })).config.phone.shortcut_url).toBe("https://www.icloud.com/shortcuts/abc");
    expect(parseConfig(JSON.stringify({ phone: { shortcut_url: 5 } })).config.phone.shortcut_url).toBeNull();
  });

  test("a sheet never carries fewer than 3 or more than 7 frames", () => {
    expect(parseConfig(JSON.stringify({ digest: { max: 8 } })).config.digest.max).toBe(7);
    expect(parseConfig(JSON.stringify({ digest: { max: 1 } })).config.digest.max).toBe(3);
    expect(parseConfig(JSON.stringify({ digest: { max: 4.5 } })).config.digest.max).toBe(5);
    expect(parseConfig(JSON.stringify({ digest: { max: 7 } })).config.digest.max).toBe(7);
  });

  test("wrong types and unknown keys fall back, bad JSON gives defaults", () => {
    const a = parseConfig(JSON.stringify({ port: "5000", extra: 1 }));
    expect(a.config.port).toBe(47821);
    expect("extra" in a.config).toBe(false);
    const b = parseConfig("{nope");
    expect(b.error).not.toBeNull();
    expect(b.config).toEqual(DEFAULT_CONFIG);
  });
});

describe("saveConfig", () => {
  let dir: string;
  let paths: Paths;
  const read = () => JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lw-config-"));
    paths = { library: "", state: dir, cache: "", logs: "" };
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("writes a fresh file when none exists, with just the patched fields", () => {
    const config = saveConfig(paths, { cloud: { enabled: true } });
    expect(config.cloud).toEqual({ enabled: true, auto: false, model: null, provider: "cli" });
    expect(read()).toEqual({ cloud: { enabled: true } });
  });

  test("merges into an existing file, leaving unrelated keys and other cloud fields untouched", () => {
    writeFileSync(join(dir, "config.json"), JSON.stringify({ sweep_weekday: 3, cloud: { enabled: true, provider: "api" } }));
    const config = saveConfig(paths, { cloud: { provider: "cli" } });
    expect(config.cloud).toEqual({ enabled: true, auto: false, model: null, provider: "cli" });
    expect(config.sweep_weekday).toBe(3);
    expect(read()).toEqual({ sweep_weekday: 3, cloud: { enabled: true, provider: "cli" } });
  });

  test("an invalid provider written by hand still falls back to cli on load", () => {
    writeFileSync(join(dir, "config.json"), JSON.stringify({ cloud: { provider: "bedrock" } }));
    expect(saveConfig(paths, { cloud: { enabled: false } }).cloud.provider).toBe("cli");
    expect(loadConfig(paths).config.cloud.provider).toBe("cli");
  });

  test("a corrupt existing file is replaced rather than merged into", () => {
    writeFileSync(join(dir, "config.json"), "{not json");
    const config = saveConfig(paths, { cloud: { enabled: true } });
    expect(config.cloud.enabled).toBe(true);
    expect(read()).toEqual({ cloud: { enabled: true } });
  });
});
