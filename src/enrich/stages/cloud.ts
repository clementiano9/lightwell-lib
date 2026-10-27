import { tmpdir } from "node:os";
import { extname } from "node:path";
import { applyDaemonPatch } from "../../core/merge.ts";
import { anthropicApiKey } from "../../core/secrets.ts";
import { loadConfig } from "../../core/config.ts";
import { composeTags, isValidTag, normalizeTag } from "../../core/vocabulary.ts";
import { netPost } from "../../net/fetch.ts";
import { Skip, scenePixels, type StageDef } from "../context.ts";
import { requireTool, run } from "../tools.ts";
import { NOT_A_LOOK } from "./tags.ts";

const DEFAULT_CLI_MODEL = "haiku";
const DEFAULT_API_MODEL = "claude-haiku-5-5";
const CLOUD_TAGS = 3;
const MEDIA_TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp" };

const JSON_SCHEMA = JSON.stringify({
  type: "object",
  properties: { tags: { type: "array", items: { type: "string" }, maxItems: CLOUD_TAGS }, summary: { type: "string", maxLength: 160 } },
  required: ["tags", "summary"],
  additionalProperties: false,
});

interface CloudResult {
  tags: string[];
  summary: string;
}

// Static text only, so it is identical on every call and the API can cache it across a whole enrichment batch
// instead of re-billing it per frame. Per-frame specifics go in buildUserPrompt, not here.
// Three lanes (what/how/about), one tag max per lane, chosen so a vision model can judge each from one still:
// design-advisor review, see PRD 5.10 cloud stage notes.
const SYSTEM_PROMPT = [
  "You tag a single image for a personal visual design reference library, in three lanes: what it is, how it looks,",
  `what it is about. Suggest at most one NEW tag per lane (${CLOUD_TAGS} total). Skip a lane rather than guess.`,
  "",
  'what it is: a format or UI pattern more specific than "website" or "screenshot" - e.g. pricing page, onboarding',
  "flow, empty state, dashboard, bento grid, command palette, nav bar, data table, poster, packaging, 3d render.",
  "how it looks: a named visual style or type treatment - e.g. glassmorphism, brutalist, swiss style, y2k,",
  "skeuomorphic, halftone, risograph, isometric, serif display, oversized type, monospace, hand lettering.",
  "what it is about: a domain, or a brand only when its name or logo is actually legible - e.g. fintech,",
  "developer tool, music app, stripe, linear.",
  "",
  "Never a colour, a mood word (clean, bold, playful, minimal, elegant, warm, dark), a generic artifact word",
  '(screenshot, image, photo, website, document), or a font/brand name you are not sure is legible in the image.',
  "Then rewrite the summary as one plain sentence under 160 characters that names what is actually shown.",
].join("\n");

function buildUserPrompt(fm: Record<string, any>): string {
  const tags: string[] = Array.isArray(fm.tags) ? fm.tags : [];
  const mood: string[] = Array.isArray(fm.mood) ? fm.mood : [];
  return [
    `type: ${fm.type}`,
    `current tags: ${tags.length ? tags.join(", ") : "(none)"}`,
    `mood: ${mood.length ? mood.join(", ") : "(none)"}`,
    `current summary: ${fm.summary ?? "(none)"}`,
    "Do not repeat a current tag.",
  ].join("\n");
}

function parseResult(text: string): CloudResult | null {
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    const raw = JSON.parse(body) as { tags?: unknown; summary?: unknown };
    if (!Array.isArray(raw.tags) || typeof raw.summary !== "string") return null;
    const tags = raw.tags.filter((t): t is string => typeof t === "string");
    return { tags, summary: raw.summary };
  } catch {
    return null;
  }
}

async function askCli(bin: string, model: string, prompt: string, mediaType: string, b64: string, env: Record<string, string | undefined>): Promise<string> {
  const line = JSON.stringify({
    type: "user",
    message: { role: "user", content: [{ type: "text", text: prompt }, { type: "image", source: { type: "base64", media_type: mediaType, data: b64 } }] },
  });
  const args = [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose", // required by the CLI whenever -p is combined with --output-format=stream-json
    "--model", model,
    "--tools", "",
    "--permission-prompts", "none",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--no-session-persistence",
    "--safe-mode", // no CLAUDE.md/AGENTS.md, skills, plugins, hooks, MCP servers, custom agents or commands
    "--disable-slash-commands",
    "--system-prompt", SYSTEM_PROMPT,
    "--json-schema", JSON_SCHEMA,
  ];
  // --safe-mode does not stop the dynamic cwd/git-status preamble Claude Code adds to the first user message;
  // running from a directory with no git repo and no AGENTS.md/CLAUDE.md ancestor keeps that preamble empty.
  const r = await run([bin, ...args], { timeoutMs: 28_000, env, stdin: `${line}\n`, cwd: tmpdir() });
  if (r.code !== 0) throw new Error(r.timedOut ? "timeout" : `claude-exit-${r.code}`);
  const out = new TextDecoder().decode(r.stdout);
  // --output-format=stream-json emits one JSON object per line; the final "result" line carries the answer.
  const last = out.trim().split("\n").pop();
  if (!last) throw new Error("claude-empty");
  const parsed = JSON.parse(last) as { result?: unknown; structured_output?: unknown; is_error?: boolean; type?: string };
  if (parsed.type !== "result" || parsed.is_error) throw new Error("claude-error");
  if (parsed.structured_output !== undefined) return JSON.stringify(parsed.structured_output);
  return typeof parsed.result === "string" ? parsed.result : JSON.stringify(parsed.result);
}

async function askApi(model: string, prompt: string, mediaType: string, b64: string, ctx: Parameters<StageDef["run"]>[0], key: string): Promise<string> {
  const body = JSON.stringify({
    model,
    max_tokens: 300,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image", source: { type: "base64", media_type: mediaType, data: b64 } }] }],
  });
  const url = ctx.env.TASTE_ANTHROPIC_URL ?? "https://api.anthropic.com/v1/messages";
  const res = await netPost("cloud", url, body, {
    counter: ctx.net,
    env: ctx.env,
    timeoutMs: 28_000,
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
  });
  const text = new TextDecoder().decode(res.bytes);
  if (res.status !== 200) throw new Error(`anthropic-${res.status}`);
  const parsed = JSON.parse(text) as { content?: Array<{ type: string; text?: string }> };
  const block = parsed.content?.find((c) => c.type === "text");
  if (!block?.text) throw new Error("anthropic-empty");
  return block.text;
}

// PRD 5.10 stage 10: opt-in per frame (`cloud: on`) and globally (`config.cloud.enabled`). `provider: cli` shells out to
// `claude -p` (default model "haiku", the owner's own Claude Code auth, no key to manage); `provider: api` calls the
// Anthropic Messages API directly with a key from ANTHROPIC_API_KEY or the Keychain item lightwell-anthropic. The frame
// shows `sent` only around the call itself, so an error or a timeout always leaves it back on `on` for the next retry.
export const cloud: StageDef = {
  name: "cloud",
  timeoutMs: 30_000,
  uses: ["tags", "summary"],
  async run(ctx) {
    const { config } = loadConfig(ctx.paths);
    if (!config.cloud.enabled) throw new Skip("cloud-off");
    const img = scenePixels(ctx);
    if (!img) throw new Skip("no-image");
    const mediaType = MEDIA_TYPES[extname(img).toLowerCase()];
    if (!mediaType) throw new Skip("cloud-unsupported-image");

    const provider = config.cloud.provider;
    let key: string | null = null;
    let claudeBin: string | null = null;
    if (provider === "api") {
      key = await anthropicApiKey(ctx.env);
      if (!key) throw new Skip("cloud-no-key");
    } else {
      claudeBin = requireTool("claude", ctx.env); // throws ToolMissing -> skip:missing-claude, same as the other optional tools
    }

    const b64 = Buffer.from(await Bun.file(img).arrayBuffer()).toString("base64");
    const prompt = buildUserPrompt(ctx.fm);
    const model = config.cloud.model ?? (provider === "api" ? DEFAULT_API_MODEL : DEFAULT_CLI_MODEL);

    try {
      applyDaemonPatch(ctx.file, { cloud: "sent" });
    } catch {
      /* best effort; the final patch below is what matters */
    }

    let result: CloudResult | null;
    try {
      const text =
        provider === "api" ? await askApi(model, prompt, mediaType, b64, ctx, key!) : await askCli(claudeBin!, model, prompt, mediaType, b64, ctx.env);
      result = parseResult(text);
      if (!result) throw new Error("cloud-unparseable");
    } catch (e) {
      try {
        applyDaemonPatch(ctx.file, { cloud: "on" });
      } catch {
        /* the next cloud run will still try to flip it off "sent" is not retriable on its own */
      }
      throw e;
    }

    const owner: string[] = ctx.fm.tags_owner ?? [];
    const removed = new Set((ctx.fm.tags_removed ?? []).map(normalizeTag));
    const current: string[] = Array.isArray(ctx.fm.tags) ? ctx.fm.tags : [];
    const mood = new Set((Array.isArray(ctx.fm.mood) ? ctx.fm.mood : []).map(normalizeTag));
    const why: Record<string, string> = { ...(ctx.fm.tags_why ?? {}) };
    const have = new Set([...current, ...owner].map(normalizeTag));
    const added: string[] = [];
    for (const raw of result.tags) {
      const tag = normalizeTag(raw);
      // The prompt already bans these; this is the enforced backstop against a model that ignores it.
      if (!isValidTag(tag) || NOT_A_LOOK.has(tag) || mood.has(tag) || have.has(tag) || removed.has(tag) || added.length >= CLOUD_TAGS) continue;
      have.add(tag);
      added.push(tag);
      why[tag] = `cloud suggestion (${model})`.slice(0, 60);
    }
    const auto = [...current.filter((t) => !owner.includes(t)), ...added];
    const tags = composeTags(owner, auto);
    const summary = result.summary.trim().slice(0, 160) || ctx.fm.summary;

    return { status: "ok", patch: { cloud: "returned", tags, tags_why: why, summary } };
  },
};
