import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { touchCache } from "../cache/fresh.ts";
import { editFrameFile } from "../core/edit.ts";
import { CliError, EXIT } from "../core/errors.ts";
import { updateFrameFile } from "../core/frame.ts";
import { ingest, normalizeUrl, type IngestInput, type IngestResult } from "../core/ingest.ts";
import { frameRel, resolveRef } from "../core/library.ts";
import { ALREADY_KEPT_LABEL } from "../core/mark.ts";
import { KEPT_LABEL } from "../core/labels.ts";
import { resolvePaths, type Paths } from "../core/paths.ts";
import { enqueue, isRetryable } from "../core/queue.ts";
import { appendEvent } from "../events.ts";
import { VERSION } from "../version.ts";
import { EXTENSION_ORIGIN } from "./identity.ts";

// Chrome's own limits: 64 MiB from the extension to a host, 1 MiB from a host back to Chrome.
export const MAX_IN_BYTES = 64 * 1024 * 1024;
export const MAX_OUT_BYTES = 1024 * 1024;
const TEXT_CAP = 20_000;
const NOT_KEPT_RETRYING = "not kept, retrying";

export interface HostReply {
  ok: boolean;
  uid?: string;
  id?: string;
  label?: string;
  duplicate?: boolean;
  error?: string;
  message?: string;
  queued?: boolean;
  retry?: boolean;
  version?: string;
}

// 4-byte length in the machine's byte order (little endian on every Mac), then UTF-8 JSON.
export function encodeMessage(reply: HostReply): Buffer {
  let body = Buffer.from(JSON.stringify(reply));
  if (body.length > MAX_OUT_BYTES - 4) body = Buffer.from(JSON.stringify({ ok: reply.ok, error: reply.error ?? "reply_too_large", label: reply.label }));
  const out = Buffer.alloc(4 + body.length);
  out.writeUInt32LE(body.length, 0);
  body.copy(out, 4);
  return out;
}

export type Frame = { kind: "message"; data: Buffer } | { kind: "too_large"; length: number };

// Collects stdin chunks and cuts them into messages without re-copying a large message once per chunk.
export class FrameReader {
  private chunks: Buffer[] = [];
  private total = 0;
  private want: number | null = null;

  constructor(private maxBytes = MAX_IN_BYTES) {}

  push(chunk: Uint8Array): void {
    if (chunk.length === 0) return;
    this.chunks.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.length));
    this.total += chunk.length;
  }

  private take(n: number): Buffer {
    const joined = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks, this.total);
    const head = joined.subarray(0, n);
    const rest = joined.subarray(n);
    this.chunks = rest.length ? [rest] : [];
    this.total = rest.length;
    return head;
  }

  next(): Frame | null {
    if (this.want === null) {
      if (this.total < 4) return null;
      this.want = this.take(4).readUInt32LE(0);
      if (this.want > this.maxBytes) return { kind: "too_large", length: this.want };
    }
    if (this.total < this.want) return null;
    const data = this.take(this.want);
    this.want = null;
    return { kind: "message", data };
  }
}

const cap = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const isJpeg = (b: Uint8Array): boolean => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const MAX_SHOT_BYTES = 8 * 1024 * 1024;

interface PageMessage {
  v: number;
  kind: string;
  url?: unknown;
  title?: unknown;
  text?: unknown;
  src?: unknown;
  page_url?: unknown;
  og_image?: unknown;
  shot_b64?: unknown;
  uid?: unknown;
  name?: unknown;
  ms?: unknown;
}

interface Extras {
  title?: string;
  sourceUrl?: string;
  shot?: Buffer;
}

const CONTEXT_CAP = 300;

// Where an image, link or video was seen: "<title> \u00b7 <address>". The title gives way; the address is never cut.
function seenOn(title: string, pageUrl: string): string | undefined {
  let address = pageUrl;
  if (address.length > CONTEXT_CAP) address = address.split(/[?#]/)[0]!;
  if (address.length > CONTEXT_CAP) address = /^https?:\/\/[^/]+/i.exec(address)?.[0] ?? "";
  if (!address) return title || undefined;
  const room = CONTEXT_CAP - address.length - 3;
  const head = room > 0 ? title.slice(0, room).trim() : "";
  return head ? `${head} \u00b7 ${address}` : address;
}

function toInput(kind: string, m: PageMessage): { input: IngestInput; extras: Extras } {
  const url = cap(m.url, 4096);
  const src = cap(m.src, 4096);
  const pageUrl = cap(m.page_url, 4096) || url;
  const title = cap(m.title, 300).trim();
  const base = { via: "extension" as const };
  const context = seenOn(title, pageUrl);
  const fromTab = { app: "Chrome" };

  let pageSource: string | undefined;
  try {
    pageSource = normalizeUrl(pageUrl);
  } catch {
    /* a page without a web address still has its picture or selection kept */
  }

  if (kind === "selection") {
    const text = cap(m.text, TEXT_CAP);
    if (text.trim() === "") throw new CliError(EXIT.usage, "the selection is empty");
    return { input: { ...base, kind: "text", text, source: { ...fromTab, context: title || undefined } }, extras: { sourceUrl: pageSource } };
  }
  if (kind === "image" && /^data:image\/[a-z0-9.+-]+;base64,/i.test(src)) {
    const comma = src.indexOf(",");
    const bytes = new Uint8Array(Buffer.from(src.slice(comma + 1), "base64"));
    const ext = /^data:image\/(png|jpeg|jpg|gif|webp|avif)/i.exec(src)?.[1]?.toLowerCase().replace("jpeg", "jpg") ?? "png";
    if (bytes.length === 0) throw new CliError(EXIT.usage, "the image is empty");
    return { input: { ...base, kind: "file", bytes, ext, name: `image.${ext}`, source: { ...fromTab, context } }, extras: { sourceUrl: pageSource } };
  }
  const target = kind === "image" || kind === "link" ? src || url : url;
  if (!target) throw new CliError(EXIT.usage, "nothing to keep: no address in the message");
  const shot = typeof m.shot_b64 === "string" && m.shot_b64 ? Buffer.from(m.shot_b64, "base64") : undefined;
  return {
    input: { ...base, kind: "url", url: target, source: { ...fromTab, context: kind === "page" ? undefined : context } },
    extras: { title: kind === "page" ? title : undefined, shot: shot && isJpeg(shot) && shot.length <= MAX_SHOT_BYTES ? shot : undefined },
  };
}

// The tab title and screenshot arrive after the frame exists, so a failure here never loses the capture.
function applyExtras(paths: Paths, r: IngestResult, extras: Extras): void {
  if (!extras.title && !extras.shot && !extras.sourceUrl) return;
  try {
    let thumbRel: string | null = null;
    if (extras.shot) {
      thumbRel = `assets/${r.id}/thumb.jpg`;
      const abs = join(paths.library, thumbRel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, extras.shot);
    }
    updateFrameFile(r.path, (doc) => {
      if (extras.title && doc.fm.title_by === "auto") doc.fm.title = extras.title.slice(0, 120);
      if (extras.sourceUrl) doc.fm.source = { ...(doc.fm.source ?? {}), url: extras.sourceUrl };
      if (thumbRel) doc.fm.assets = { original: doc.fm.assets?.original ?? null, thumb: thumbRel, extra: doc.fm.assets?.extra ?? [], full_media: doc.fm.assets?.full_media ?? false };
    });
  } catch {
    /* the frame stays as ingest wrote it */
  }
}

function capture(paths: Paths, kind: string, m: PageMessage): HostReply {
  const t0 = performance.now();
  let input: IngestInput;
  let extras: Extras;
  try {
    ({ input, extras } = toInput(kind, m));
  } catch (e) {
    return { ok: false, error: "bad_message", label: "not kept", message: (e as Error).message };
  }
  let r: IngestResult;
  try {
    r = ingest(paths, input);
  } catch (e) {
    const message = (e as Error).message;
    if (!isRetryable(e)) return { ok: false, error: e instanceof CliError && e.code === EXIT.usage ? "unsupported" : "not_kept", label: "not kept", message };
    try {
      enqueue(paths, input, message);
      return { ok: false, error: "not_kept", queued: true, label: NOT_KEPT_RETRYING, message };
    } catch {
      return { ok: false, error: "not_kept", queued: false, retry: true, label: NOT_KEPT_RETRYING, message };
    }
  }
  if (!r.duplicate) {
    applyExtras(paths, r, extras);
    touchCache(paths, frameRel(r.id));
  }
  appendEvent(paths, "capture", { via: "extension", ms: Math.round(performance.now() - t0), duplicate: r.duplicate });
  return { ok: true, uid: r.uid, id: r.id, duplicate: r.duplicate, label: r.duplicate ? ALREADY_KEPT_LABEL : KEPT_LABEL };
}

async function addNote(paths: Paths, m: PageMessage): Promise<HostReply> {
  const text = cap(m.text, 2000).trim();
  const uid = cap(m.uid, 64);
  if (!uid || !text) return { ok: false, error: "bad_message", message: "a note needs a uid and text" };
  try {
    const file = await resolveRef(paths, uid);
    editFrameFile(file, (fm) => {
      fm.note = text;
    });
    touchCache(paths, `frames/${file.slice(file.lastIndexOf("/") + 1)}`);
    appendEvent(paths, "note_added", { via: "extension" });
    return { ok: true, uid };
  } catch (e) {
    return { ok: false, error: "not_found", message: (e as Error).message };
  }
}

const PAGE_KINDS = new Set(["page", "selection", "image", "link", "video"]);

export async function handleMessage(paths: Paths, raw: unknown): Promise<HostReply> {
  const m = raw as PageMessage | null;
  if (!m || typeof m !== "object" || m.v !== 1 || typeof m.kind !== "string") return { ok: false, error: "bad_message", message: "expected {v:1, kind}" };
  if (PAGE_KINDS.has(m.kind)) return capture(paths, m.kind, m);
  if (m.kind === "note") return addNote(paths, m);
  if (m.kind === "event") {
    const ms = Number(m.ms);
    if (m.name === "mark" && Number.isFinite(ms) && ms >= 0 && ms < 600_000) appendEvent(paths, "mark", { via: "extension", ms: Math.round(ms) });
    return { ok: true };
  }
  if (m.kind === "ping") return { ok: true, version: VERSION };
  return { ok: false, error: "bad_message", message: `unknown kind ${JSON.stringify(m.kind).slice(0, 40)}` };
}

async function respond(paths: Paths, data: Buffer): Promise<HostReply> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data.toString("utf8"));
  } catch {
    return { ok: false, error: "bad_message", message: "not JSON" };
  }
  try {
    return await handleMessage(paths, parsed);
  } catch (e) {
    return { ok: false, error: "internal", message: (e as Error).message.slice(0, 200) };
  }
}

// Reads messages until stdin closes. A caller whose origin is not the extension gets {"ok":false,"error":"origin"}
// for its first message and nothing else happens.
export async function serve(origin: string | undefined, input: AsyncIterable<Uint8Array>, write: (b: Buffer) => Promise<void>, paths: Paths): Promise<number> {
  const reader = new FrameReader();
  const allowed = origin === EXTENSION_ORIGIN;
  for await (const chunk of input) {
    reader.push(chunk);
    for (let f = reader.next(); f; f = reader.next()) {
      if (f.kind === "too_large") {
        await write(encodeMessage({ ok: false, error: "too_large" }));
        return EXIT.error;
      }
      if (!allowed) {
        await write(encodeMessage({ ok: false, error: "origin" }));
        return EXIT.ok;
      }
      await write(encodeMessage(await respond(paths, f.data)));
    }
  }
  return EXIT.ok;
}

export async function runNativeHostCommand(args: string[]): Promise<number> {
  const origin = args.find((a) => a.startsWith("chrome-extension://"));
  return serve(origin, Bun.stdin.stream() as unknown as AsyncIterable<Uint8Array>, (b) => Bun.write(Bun.stdout, b).then(() => undefined), resolvePaths());
}
