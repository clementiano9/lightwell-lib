// @dr DR-13, DR-18
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    // no "interface" (on most of the library), no "glass" beside "glassmorphism", no word off the list, no second spelling
    expect(fm.tags).toEqual(["pricing page", "finance", "glassmorphism", "paper", "metal", "serif display", "card grid"]);
    expect(fm.tags_why.paper).toBe("material, from haiku");
    expect(Object.values(fm.tags_why).some((w) => String(w).startsWith("vision label"))).toBe(false);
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

  test.skipIf(!canRun())("waits when there is no small copy, and never sends the original instead", async () => {
    const { uid, id, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: true, provider: "cli" });
    rmSync(join(sb.home, "assets", id, "thumb.jpg"));
    const log = join(sb.root, "claude.log");
    const r = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_LOG: log } });
    expect(r.json().stages.cloud).toBe("skip:no-small-copy");
    expect(existsSync(log)).toBe(false);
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

  test.skipIf(!canRun())("a frame opted in before the global switch is on sends once the owner turns it on, with no --force needed", async () => {
    const { uid, file } = await addWait(sb, media("images", "clean-ui.png"));
    optIn(file);
    configure(sb, { enabled: false });
    const first = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE } });
    expect(first.json().stages.cloud).toBe("skip:cloud-off");

    configure(sb, { enabled: true, provider: "cli" });
    // taste enrich always retries skips (src/cli/commands/enrich.ts); skip:cloud-off must be in that retriable set.
    const second = await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE } });
    expect(second.json().stages.cloud).toBe("ok");
    expect((await taste(sb, ["get", uid, "--json"])).json().cloud).toBe("returned");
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

describe("every new image", () => {
  const add = async (cloud: Record<string, unknown>) => {
    configure(sb, cloud);
    return addWait(sb, media("images", "clean-ui.png"), [], { TASTE_CLAUDE_BIN: FAKE_CLAUDE });
  };

  test.skipIf(!canRun())("a new image is tagged without being opted in by hand", async () => {
    const { uid } = await add({ enabled: true, auto: true, provider: "cli" });
    const fm = (await taste(sb, ["get", uid, "--json"])).json();
    expect(fm.cloud).toBe("returned");
    expect(fm.tags).toContain("glassmorphism");
  });

  test("a new video is opted in too, and another file is not", async () => {
    configure(sb, { enabled: true, auto: true });
    const cloudOf = async (path: string) => {
      const { uid } = (await taste(sb, ["add", path, "--json"])).json();
      return (await taste(sb, ["get", uid, "--json"])).json().cloud;
    };
    const clip = join(sb.root, "clip.mp4");
    const doc = join(sb.root, "brief.pdf");
    writeFileSync(clip, "not a real video");
    writeFileSync(doc, "not a real pdf");
    expect(await cloudOf(clip)).toBe("on");
    expect(await cloudOf(doc)).toBe("off");
  });

  test.skipIf(!canRun())("nothing is sent while the cloud model is off, or auto is off", async () => {
    for (const cloud of [{ enabled: false, auto: true }, { enabled: true, auto: false }]) {
      const { uid } = await add(cloud);
      expect((await taste(sb, ["get", uid, "--json"])).json().cloud).toBe("off");
      sb.cleanup();
      sb = sandbox();
    }
  });

  test.skipIf(!canRun())("a second run replaces earlier automatic tags and keeps the owner's", async () => {
    const { uid, file } = await add({ enabled: true, auto: true, provider: "cli" });
    await taste(sb, ["tag", uid, "+mine", "-paper"]);
    updateFrameFile(file, (doc) => {
      doc.fm.tags = [...doc.fm.tags, "old idea", "light"];
      doc.fm.tags_why = { ...doc.fm.tags_why, "old idea": "cloud suggestion (haiku)", light: "your word in text seen" };
      doc.fm.cloud = "on";
    });
    await taste(sb, ["enrich", "--uid", uid, "--stage", "cloud", "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_MODE: "generic-tags" } });
    const fm = (await taste(sb, ["get", uid, "--json"])).json();
    expect(fm.tags.slice(0, 4)).toEqual(["mine", "graphic design", "poster", "halftone"]);
    for (const gone of ["glassmorphism", "paper", "old idea", "light"]) expect(fm.tags).not.toContain(gone);
  });

  test.skipIf(!canRun())("a local re-run and an owner edit both keep the design tags", async () => {
    const { uid } = await add({ enabled: true, auto: true, provider: "cli" });
    await taste(sb, ["enrich", "--uid", uid, "--stage", "tags", "--json"], { env: { TASTE_CLAUDE_BIN: FAKE_CLAUDE } });
    await taste(sb, ["tag", uid, "+mine", "-metal"]);
    const fm = (await taste(sb, ["get", uid, "--json"])).json();
    expect(fm.tags[0]).toBe("mine");
    expect(fm.tags).toContain("finance");
    expect(fm.tags).not.toContain("metal");
    expect(fm.tags.length).toBeLessThanOrEqual(7);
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
    let sent: any = null;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: async (req) => {
        sent = await req.json();
        return Response.json({ content: [{ type: "text", text: JSON.stringify({ category: "graphic design", subcategory: "poster", style: ["halftone"], typography: [], material: ["paper"], layout: [], subject: [], summary: "A halftone poster." }) }] });
      },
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
      // Without a schema the API answers in prose, which cannot be parsed into tags.
      expect(sent.output_config.format.type).toBe("json_schema");
      expect(JSON.stringify(sent.output_config)).not.toContain("maxItems"); // the API rejects it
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
