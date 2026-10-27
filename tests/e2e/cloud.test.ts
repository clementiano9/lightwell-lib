// @dr DR-13, DR-18
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyClipPatch } from "../../src/core/clip-patch.ts";
import { updateFrameFile } from "../../src/core/frame.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { addWait, hasMagick, hasVision, media } from "../enrich-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const FAKE_CLAUDE = join(import.meta.dir, "..", "fixtures", "bin", "fake-claude");
const configure = (sb: Sandbox, cloud: Record<string, unknown>) => writeFileSync(join(sb.state, "config.json"), JSON.stringify({ cloud }));
const canRun = () => hasVision && hasMagick;
// The owner's own opt-in (PATCH /api/clips/:uid in production): the daemon patch path can never flip cloud off -> on.
const optIn = (file: string) => updateFrameFile(file, (doc) => applyClipPatch(doc, { cloud: "on" }, new Date()));

describe("cloud stage, provider: cli", () => {
  test.skipIf(!canRun())("sends the thumbnail to claude -p and merges its tag and summary suggestions", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: true, provider: "cli" });
    const log = join(sb.root, "claude.log");

    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_LOG: log } });
    expect(r.code).toBe(0);
    expect(r.json().stages.cloud).toBe("ok");

    const fm = (await taste(sb, ["get", uid, "--json"])).json();
    expect(fm.cloud).toBe("returned");
    expect(fm.tags).toContain("glass card");
    expect(fm.tags).toContain("warm gradient");
    expect(fm.tags_why["glass card"]).toBe("cloud suggestion (haiku)");
    expect(fm.summary).toBe("A glossy pricing card over a warm dusk gradient.");
    const invocation = readFileSync(log, "utf8");
    expect(invocation).toContain("--model haiku");
    // the claude CLI requires --output-format=stream-json (not json) alongside --input-format stream-json, and
    // --verbose alongside -p + --output-format=stream-json; confirmed against the real binary (not this fixture).
    expect(invocation).toContain("--output-format stream-json");
    expect(invocation).toContain("--verbose");
    // locks in that the call cannot see the owner's CLAUDE.md/AGENTS.md, skills or plugins, and does not run from
    // a directory whose git status or AGENTS.md ancestry Claude Code would otherwise fold into the first turn.
    expect(invocation).toContain("--safe-mode");
    expect(invocation).toContain("--disable-slash-commands");
    expect(invocation).toContain("--setting-sources ");
    const pwd = invocation.match(/^pwd=(\S+)/)?.[1] ?? "";
    expect(pwd).not.toBe("");
    expect(pwd).not.toContain("lw-test-"); // must not run from inside the sandbox library, where a real library could have its own git status
  });

  test.skipIf(!canRun())("drops a generic or mood word even if the model returns one, keeping only the rest", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: true, provider: "cli" });
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], {
      env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_MODE: "generic-tags" },
    });
    expect(r.json().stages.cloud).toBe("ok");
    const fm = (await taste(sb, ["get", uid, "--json"])).json();
    expect(fm.mood).toContain("clean"); // the mood this fixture image is given; the model's "clean" tag collides with it
    expect(fm.tags).toContain("halftone");
    expect(fm.tags).not.toContain("screenshot"); // stoplisted generic artifact word
    expect(fm.tags).not.toContain("clean"); // already said by mood
  });

  test.skipIf(!canRun())("never runs for a frame the owner did not opt in", async () => {
    const { uid } = await addWait(sb, media("images", "clean-ui.png"));
    configure(sb, { enabled: true, provider: "cli" });
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE } });
    expect(r.json().stages.cloud).toBeUndefined();
  });

  test.skipIf(!canRun())("a global switch off skips even an opted-in frame", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: false });
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE } });
    expect(r.json().stages.cloud).toBe("skip:cloud-off");
  });

  test.skipIf(!canRun())("a missing claude binary skips rather than fails", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: true, provider: "cli" });
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { TASTE_CLAUDE_BIN: "/nonexistent" } });
    expect(r.json().stages.cloud).toBe("skip:missing-claude");
    expect((await taste(sb, ["get", uid, "--json"])).json().cloud).toBe("on");
  });

  test.skipIf(!canRun())("an error response reverts the frame from sent back to on", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: true, provider: "cli" });
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], {
      env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_MODE: "bad-json", TASTE_TEST_BACKOFF_MS: "0" },
    });
    expect(r.json().stages.cloud.startsWith("error:")).toBe(true);
    expect((await taste(sb, ["get", uid, "--json"])).json().cloud).toBe("on");
  });

  test.skipIf(!canRun())("a claude exit code also reverts the frame back to on", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: true, provider: "cli" });
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], {
      env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_MODE: "nonzero", TASTE_TEST_BACKOFF_MS: "0" },
    });
    expect(r.json().stages.cloud.startsWith("error:")).toBe(true);
    expect((await taste(sb, ["get", uid, "--json"])).json().cloud).toBe("on");
  });
});

describe("cloud stage, provider: api", () => {
  test.skipIf(!canRun())("skips with a clear reason when no key is configured", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: true, provider: "api" });
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { ANTHROPIC_API_KEY: "" } });
    expect(r.json().stages.cloud).toBe("skip:cloud-no-key");
  });

  test.skipIf(!canRun())("posts to the Anthropic Messages API and merges its suggestions", async () => {
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () =>
        Response.json({ content: [{ type: "text", text: JSON.stringify({ tags: ["halftone"], summary: "A halftone poster." }) }] }),
    });
    try {
      const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
      optIn(file);
      configure(sb, { enabled: true, provider: "api" });
      const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], {
        env: { ANTHROPIC_API_KEY: "sk-test-key", TASTE_ANTHROPIC_URL: `http://127.0.0.1:${server.port}/v1/messages` },
      });
      expect(r.json().stages.cloud).toBe("ok");
      const fm = (await taste(sb, ["get", uid, "--json"])).json();
      expect(fm.tags).toContain("halftone");
      expect(fm.summary).toBe("A halftone poster.");
    } finally {
      server.stop(true);
    }
  });

  test.skipIf(!canRun())("TASTE_NET=deny still blocks the api provider's call", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: true, provider: "api" });
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], {
      env: { ANTHROPIC_API_KEY: "sk-test-key", TASTE_NET: "deny" },
    });
    expect(r.json().stages.cloud).toBe("skip:net-denied");
  });
});
