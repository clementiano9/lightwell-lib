// @dr DR-22, DR-35
import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG, parseConfig } from "../../src/core/config.ts";

describe("config defaults", () => {
  test("match PRD 5.3 and every optional feature ships off", () => {
    expect(DEFAULT_CONFIG).toEqual({
      library: "~/Taste",
      port: 47821,
      hotkeys: { region: "ctrl+cmd+k", clipboard: null },
      phone_inbox: "~/Library/Mobile Documents/com~apple~CloudDocs/Lightwell Inbox",
      phone: { shortcut_url: null },
      digest: { max: 5, min_score: 0.25, store_task_head: true, session_card: true },
      cloud: { enabled: false, model: null },
      sweep_weekday: 0,
    });
  });

  test("a partial file merges over the defaults", () => {
    const { config, error } = parseConfig(JSON.stringify({ port: 5000, digest: { max: 6 }, cloud: { enabled: true } }));
    expect(error).toBeNull();
    expect(config.port).toBe(5000);
    expect(config.digest).toEqual({ max: 6, min_score: 0.25, store_task_head: true, session_card: true });
    expect(config.cloud.enabled).toBe(true);
    expect(config.hotkeys.clipboard).toBeNull();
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
