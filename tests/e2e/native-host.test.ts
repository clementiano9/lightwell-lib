// @dr DR-02, DR-26, DR-08, DR-09
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { frameFiles, sandbox, type Sandbox } from "../helpers.ts";
import { startTestDaemon } from "../daemon-helpers.ts";
import { callHost, lengthPrefixed, parseReplies, percentile } from "../host-helpers.ts";
import { FrameReader, MAX_OUT_BYTES, encodeMessage } from "../../src/native-host/host.ts";
import { EXTENSION_ID, EXTENSION_ORIGIN, extensionIdFromKey } from "../../src/native-host/identity.ts";
import { parseFrameText } from "../../src/core/frame.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => {
  try {
    chmodSync(join(sb.home, "assets"), 0o700);
  } catch {
    /* not created in every test */
  }
  sb.cleanup();
});

const page = (over: Record<string, unknown> = {}) => ({ v: 1, kind: "page", url: "https://example.com/dusk-poster", title: "Dusk Poster", text: "", src: "", page_url: "https://example.com/dusk-poster", og_image: "", shot_b64: null, ...over });
const frameOf = (file: string) => parseFrameText(readFileSync(join(sb.home, "frames", file), "utf8"));

async function tinyJpeg(): Promise<string> {
  const p = Bun.spawnSync(["magick", "-size", "64x48", "gradient:#d9a066-#2a1f2e", "jpg:-"], { stdout: "pipe", stderr: "ignore" });
  return Buffer.from(p.stdout).toString("base64");
}

describe("framing", () => {
  test("a message split into tiny pieces is reassembled; two messages in one write are both returned", () => {
    const a = lengthPrefixed({ v: 1, kind: "ping" });
    const b = lengthPrefixed({ v: 1, kind: "ping", extra: "x".repeat(300) });
    const reader = new FrameReader();
    const got: string[] = [];
    for (const byte of Buffer.concat([a, b])) {
      reader.push(Uint8Array.of(byte));
      for (let f = reader.next(); f; f = reader.next()) if (f.kind === "message") got.push(f.data.toString());
    }
    expect(got.length).toBe(2);
    expect(JSON.parse(got[1]!).extra.length).toBe(300);
    const both = new FrameReader();
    both.push(Buffer.concat([a, b]));
    expect(both.next()?.kind).toBe("message");
    expect(both.next()?.kind).toBe("message");
    expect(both.next()).toBeNull();
  });

  test("a declared length over the cap is refused before any payload is read", () => {
    const r = new FrameReader(1000);
    const head = Buffer.alloc(4);
    head.writeUInt32LE(5000, 0);
    r.push(head);
    expect(r.next()).toEqual({ kind: "too_large", length: 5000 });
  });

  test("a reply never leaves the host over 1 MB", () => {
    const out = encodeMessage({ ok: false, error: "x", message: "y".repeat(2 * 1024 * 1024) });
    expect(out.length).toBeLessThan(MAX_OUT_BYTES);
    expect(parseReplies(out)[0]!.ok).toBe(false);
  });

  test("the extension id is the 32-character a-p id of the manifest key", () => {
    expect(EXTENSION_ID).toMatch(/^[a-p]{32}$/);
    expect(EXTENSION_ORIGIN).toBe(`chrome-extension://${EXTENSION_ID}/`);
    const manifest = JSON.parse(readFileSync(join(import.meta.dir, "..", "..", "extension", "manifest.json"), "utf8"));
    expect(extensionIdFromKey(manifest.key)).toBe(EXTENSION_ID);
  });
});

describe("page message", () => {
  test("keeps the page: ok within 1,000 ms, a latent frame with captured_via extension", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, [page()]);
    expect(r.code).toBe(0);
    expect(r.replies.length).toBe(1);
    expect(r.replies[0]!.ok).toBe(true);
    expect(r.replies[0]!.label).toBe("kept · fresh");
    expect(r.ms).toBeLessThan(1000);
    const files = frameFiles(sb);
    expect(files.length).toBe(1);
    const { fm } = frameOf(files[0]!);
    expect(fm.captured_via).toBe("extension");
    expect(fm.source.url).toBe("https://example.com/dusk-poster");
    expect(fm.source.app).toBe("Chrome");
    expect(fm.state).toBe("latent");
    expect(fm.type).toBe("page");
    expect(fm.uid).toBe(r.replies[0]!.uid);
  });

  test("the tab title becomes the (automatic) title and a JPEG shot becomes the thumbnail", async () => {
    const shot = await tinyJpeg();
    const r = await callHost(sb, EXTENSION_ORIGIN, [page({ shot_b64: shot })]);
    expect(r.replies[0]!.ok).toBe(true);
    const { fm } = frameOf(frameFiles(sb)[0]!);
    expect(fm.title).toBe("Dusk Poster");
    expect(fm.title_by).toBe("auto");
    expect(fm.assets.thumb).toBe(`assets/${r.replies[0]!.id}/thumb.jpg`);
    expect(existsSync(join(sb.home, fm.assets.thumb))).toBe(true);
    expect(Buffer.from(readFileSync(join(sb.home, fm.assets.thumb))).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });

  test("a shot that is not a JPEG is ignored, the page is still kept", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, [page({ shot_b64: Buffer.from("not a jpeg at all").toString("base64") })]);
    expect(r.replies[0]!.ok).toBe(true);
    expect(frameOf(frameFiles(sb)[0]!).fm.assets?.thumb ?? null).toBeNull();
  });

  test("a 3 MB shot_b64 is accepted and the reply stays far under 1 MB", async () => {
    let size = 1800;
    let b64 = "";
    while (b64.length < 3_000_000) {
      const p = Bun.spawnSync(["magick", "-size", `${size}x${size}`, "xc:gray50", "-attenuate", "1", "+noise", "Random", "-quality", "96", "jpg:-"], { stdout: "pipe", stderr: "ignore" });
      b64 = Buffer.from(p.stdout).toString("base64");
      size += 400;
    }
    const r = await callHost(sb, EXTENSION_ORIGIN, [page({ shot_b64: b64 })]);
    expect(r.replies[0]!.ok).toBe(true);
    expect(r.rawBytes).toBeLessThan(MAX_OUT_BYTES);
    expect(existsSync(join(sb.home, "assets", r.replies[0]!.id, "thumb.jpg"))).toBe(true);
  });

  test("the same page twice within five minutes is 'already kept' with the same uid", async () => {
    const a = await callHost(sb, EXTENSION_ORIGIN, [page()]);
    const b = await callHost(sb, EXTENSION_ORIGIN, [page()]);
    expect(b.replies[0]!.duplicate).toBe(true);
    expect(b.replies[0]!.label).toBe("already kept");
    expect(b.replies[0]!.uid).toBe(a.replies[0]!.uid);
    expect(frameFiles(sb).length).toBe(1);
  });

  test("a capture event is written for taste stats", async () => {
    await callHost(sb, EXTENSION_ORIGIN, [page(), { v: 1, kind: "event", name: "mark", ms: 42 }]);
    const lines = readFileSync(join(sb.state, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.find((e) => e.e === "capture")?.via).toBe("extension");
    expect(lines.find((e) => e.e === "mark")).toMatchObject({ via: "extension", ms: 42 });
  });
});

describe("other contexts", () => {
  test("selection becomes a text frame that remembers the page", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, [page({ kind: "selection", text: "warm dusk light on a quiet street", url: "https://example.com/a#frag", page_url: "https://example.com/a#frag" })]);
    expect(r.replies[0]!.ok).toBe(true);
    const { fm, body } = frameOf(frameFiles(sb)[0]!);
    expect(fm.type).toBe("text");
    expect(fm.source.url).toBe("https://example.com/a");
    expect(fm.source.context).toBe("Dusk Poster");
    expect(body).toContain("warm dusk light on a quiet street");
  });

  test("an empty selection is refused and nothing is written", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, [page({ kind: "selection", text: "   " })]);
    expect(r.replies[0]).toMatchObject({ ok: false, error: "bad_message" });
    expect(frameFiles(sb).length).toBe(0);
  });

  test("image, link and video keep their own address and the title and address of the page they came from", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, [
      page({ kind: "image", src: "https://cdn.example.com/p/dusk.jpg", url: "https://cdn.example.com/p/dusk.jpg" }),
      page({ kind: "link", src: "https://example.org/essay", url: "https://example.org/essay" }),
      page({ kind: "video", src: "https://www.youtube.com/watch?v=abc", url: "https://www.youtube.com/watch?v=abc" }),
    ]);
    expect(r.replies.map((x) => x.ok)).toEqual([true, true, true]);
    const frames = frameFiles(sb).map((f) => frameOf(f).fm);
    const by = (u: string) => frames.find((f) => f.source.url === u)!;
    expect(by("https://cdn.example.com/p/dusk.jpg").source.context).toBe("Dusk Poster \u00b7 https://example.com/dusk-poster");
    expect(by("https://example.org/essay").source.context).toBe("Dusk Poster \u00b7 https://example.com/dusk-poster");
    expect(by("https://example.org/essay").captured_via).toBe("extension");
    expect(by("https://www.youtube.com/watch?v=abc").type).toBe("video");
  });

  test("without a page title the context is the page address", async () => {
    await callHost(sb, EXTENSION_ORIGIN, [page({ kind: "link", src: "https://example.org/essay", url: "https://example.org/essay", title: "" })]);
    expect(frameOf(frameFiles(sb)[0]!).fm.source.context).toBe("https://example.com/dusk-poster");
  });

  test("a long title gives way to the address, and a long address loses its query, never its end", async () => {
    const long = `https://example.com/p?q=${"x".repeat(400)}`;
    await callHost(sb, EXTENSION_ORIGIN, [
      page({ kind: "link", src: "https://example.org/a", url: "https://example.org/a", title: "Dusk ".repeat(100) }),
      page({ kind: "link", src: "https://example.org/b", url: "https://example.org/b", page_url: long }),
    ]);
    const frames = frameFiles(sb).map((f) => frameOf(f).fm);
    const context = (u: string): string => frames.find((f) => f.source.url === u)!.source.context;
    expect(context("https://example.org/a").length).toBeLessThanOrEqual(300);
    expect(context("https://example.org/a")).toEndWith(" \u00b7 https://example.com/dusk-poster");
    expect(context("https://example.org/b")).toBe("Dusk Poster \u00b7 https://example.com/p");
  });

  test("an image given as a data: URL is stored as an image file", async () => {
    const png = readFileSync(join(import.meta.dir, "..", "fixtures", "images", "night.png")).toString("base64");
    const r = await callHost(sb, EXTENSION_ORIGIN, [page({ kind: "image", src: `data:image/png;base64,${png}`, url: "" })]);
    expect(r.replies[0]!.ok).toBe(true);
    const { fm } = frameOf(frameFiles(sb)[0]!);
    expect(fm.type).toBe("image");
    expect(fm.assets.original).toMatch(/^assets\/.+\/original\.png$/);
    expect(fm.source.url).toBe("https://example.com/dusk-poster");
    expect(fm.source.context).toBe("Dusk Poster \u00b7 https://example.com/dusk-poster");
  });

  test("a note is written to the frame", async () => {
    const kept = await callHost(sb, EXTENSION_ORIGIN, [page()]);
    const r = await callHost(sb, EXTENSION_ORIGIN, [{ v: 1, kind: "note", uid: kept.replies[0]!.uid, text: "the grain on the sky" }]);
    expect(r.replies[0]!.ok).toBe(true);
    expect(frameOf(frameFiles(sb)[0]!).fm.note).toBe("the grain on the sky");
  });
});

describe("protocol edges", () => {
  test("another origin gets {ok:false,error:origin} and no frame, even with a valid message", async () => {
    for (const origin of ["chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/", null]) {
      const r = await callHost(sb, origin, [page()]);
      expect(r.replies).toEqual([{ ok: false, error: "origin" }]);
      expect(r.code).toBe(0);
    }
    expect(frameFiles(sb).length).toBe(0);
  });

  test("bad JSON and unknown kinds get an error reply and the host keeps serving", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, ["{not json", { v: 1, kind: "frobnicate" }, { v: 2, kind: "page" }, { v: 1, kind: "ping" }]);
    expect(r.replies.map((x) => x.ok)).toEqual([false, false, false, true]);
    expect(r.replies[0]!.error).toBe("bad_message");
  });

  test("a message that declares more than the cap gets too_large and a non-zero exit", async () => {
    const proc = Bun.spawn([...(await import("../host-helpers.ts")).tasteCommand(), "native-host", EXTENSION_ORIGIN], { env: sb.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    const head = Buffer.alloc(4);
    head.writeUInt32LE(0xfffffff0, 0);
    proc.stdin.write(head);
    await proc.stdin.flush();
    const out = Buffer.from(await new Response(proc.stdout).arrayBuffer());
    expect(parseReplies(out)[0]).toEqual({ ok: false, error: "too_large" });
    expect(await proc.exited).toBe(1);
  });

  test("a message written one byte at a time is still understood", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, [{ v: 1, kind: "ping" }], { chunk: 1 });
    expect(r.replies[0]!.ok).toBe(true);
  });

  test("stdin closing with no message ends the host quietly", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, []);
    expect(r.code).toBe(0);
    expect(r.rawBytes).toBe(0);
  });

  test("nothing but protocol frames is ever written to stdout", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, [page(), page({ url: "chrome://newtab", page_url: "chrome://newtab" })]);
    expect(r.rawBytes).toBe(r.replies.reduce((n, x) => n + 4 + Buffer.byteLength(JSON.stringify(x)), 0));
  });
});

describe("failure is visible and durable", () => {
  test("pages the host cannot keep (chrome://, file://) say 'not kept' and are not queued", async () => {
    const r = await callHost(sb, EXTENSION_ORIGIN, [page({ url: "chrome://newtab", page_url: "chrome://newtab" }), page({ url: "file:///etc/hosts", page_url: "file:///etc/hosts" })]);
    for (const reply of r.replies) expect(reply).toMatchObject({ ok: false, error: "unsupported", label: "not kept" });
    expect(existsSync(join(sb.state, "queue"))).toBe(false);
  });

  test("a write that fails is queued for the daemon and reported as 'not kept, retrying'", async () => {
    const first = await callHost(sb, EXTENSION_ORIGIN, [page()]);
    expect(first.replies[0]!.ok).toBe(true);
    chmodSync(join(sb.home, "assets"), 0o500);
    chmodSync(join(sb.home, "frames"), 0o500);
    try {
      const r = await callHost(sb, EXTENSION_ORIGIN, [page({ kind: "selection", text: "kept while the disk says no" })]);
      expect(r.replies[0]).toMatchObject({ ok: false, queued: true, label: "not kept, retrying", error: "not_kept" });
      const queued = readdirSync(join(sb.state, "queue")).filter((n) => n.endsWith(".json"));
      expect(queued.length).toBe(1);
      expect(JSON.parse(readFileSync(join(sb.state, "queue", queued[0]!), "utf8")).input.via).toBe("extension");
    } finally {
      chmodSync(join(sb.home, "frames"), 0o700);
      chmodSync(join(sb.home, "assets"), 0o700);
    }
  });
});

describe("round trip to the daemon", () => {
  test("a frame written by the host is served by the daemon and carries via extension", async () => {
    const d = await startTestDaemon(sb);
    try {
      const r = await callHost(sb, EXTENSION_ORIGIN, [page()]);
      const uid = r.replies[0]!.uid;
      const t0 = performance.now();
      let got: any = null;
      while (performance.now() - t0 < 2000 && !got) {
        const res = await d.get(`/api/clips/${uid}`);
        if (res.status === 200) got = res.json();
        else await Bun.sleep(50);
      }
      expect(got).not.toBeNull();
      expect(got.captured_via).toBe("extension");
      expect(got.source.url).toBe("https://example.com/dusk-poster");
      const list = (await d.get("/api/clips?ledge=fresh")).json<{ items: Array<{ uid: string }> }>();
      expect(list.items.map((i) => i.uid)).toContain(uid);
    } finally {
      await d.stop();
    }
  });
});

describe("latency", () => {
  test("p95 of 20 page keeps, one process each, is under 1,000 ms", async () => {
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const r = await callHost(sb, EXTENSION_ORIGIN, [page({ url: `https://example.com/p/${i}`, page_url: `https://example.com/p/${i}`, title: `Page ${i}` })]);
      expect(r.replies[0]!.ok).toBe(true);
      times.push(r.ms);
    }
    console.log(`native_host_p95_ms=${Math.round(percentile(times, 95))} p50=${Math.round(percentile(times, 50))} (${process.env.TASTE_BIN ? "compiled" : "bun source"})`);
    expect(percentile(times, 95)).toBeLessThan(1000);
  });
});
