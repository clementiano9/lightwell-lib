// @dr DR-04
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { companionNamesFor, parseSidecar, parseTextShare, probePhoneInbox, readShortcutUrl, resolvePhoneInbox, resolvePhoneInboxes, sidecarNameFor } from "../../src/core/phone.ts";
import { defaultCacheDir, defaultStateDir } from "../../src/core/paths.ts";
import type { PhoneInboxOptions } from "../../src/daemon/phone-inbox.ts";
import { startTestDaemon, type TestDaemon } from "../daemon-helpers.ts";
import { fixture, sandbox, taste, type Sandbox } from "../helpers.ts";

setDefaultTimeout(30_000);

let sb: Sandbox;
let td: TestDaemon | null;
let inbox: string;
let saved: string | undefined;

beforeEach(() => {
  sb = sandbox();
  td = null;
  inbox = join(sb.state, "phone");
  saved = process.env.TASTE_PHONE_INBOX;
});
afterEach(async () => {
  if (saved === undefined) delete process.env.TASTE_PHONE_INBOX;
  else process.env.TASTE_PHONE_INBOX = saved;
  for (const d of ["assets", "frames"]) {
    try {
      chmodSync(join(sb.home, d), 0o700);
    } catch {
      /* not created */
    }
  }
  try {
    chmodSync(inbox, 0o700);
  } catch {
    /* not created */
  }
  await td?.stop();
  sb.cleanup();
});

const FAST: PhoneInboxOptions = { stableMs: 300, graceMs: 700, activeMs: 80, idleMs: 200, slowMs: 150 };

async function start(opts: PhoneInboxOptions | undefined = undefined, mk = true): Promise<TestDaemon> {
  if (mk) mkdirSync(inbox, { recursive: true });
  process.env.TASTE_PHONE_INBOX = inbox;
  td = await startTestDaemon(sb, opts === undefined ? {} : { phoneInbox: opts });
  return td;
}

async function until<T>(what: string, ms: number, probe: () => Promise<T | null | false> | T | null | false): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await Bun.sleep(25);
  }
}

const frames = async (): Promise<any[]> => (await td!.get("/api/clips?limit=100")).json().items;
const inboxLeft = () => readdirSync(inbox).sort();
const put = (name: string, from: string) => copyFileSync(from, join(inbox, name));
const sidecar = (name: string, body: object | string) => writeFileSync(join(inbox, name), typeof body === "string" ? body : JSON.stringify(body));

describe("the phone inbox watcher", () => {
  test("an image and its sidecar become a frame within 6 seconds with captured_via phone and the sidecar note", async () => {
    await start();
    const t0 = Date.now();
    put("lw-20261001T101500.png", fixture("rose-flat.png"));
    sidecar("lw-20261001T101500.lightwell.json", { url: "https://example.com/post/42", note: "the dusty rose card, for the pantone page", captured_at: "2026-09-30T08:15:00+01:00" });
    const f = await until("a frame from the share", 6000, async () => (await frames())[0] ?? null);
    expect(Date.now() - t0).toBeLessThan(6000);
    expect(f.captured_via).toBe("phone");
    expect(f.type).toBe("image");
    expect(f.note).toBe("the dusty rose card, for the pantone page");
    expect(f.source.context).toBe("https://example.com/post/42");
    expect(f.captured_at.startsWith("2026-09-30T")).toBe(true);
    await until("the inbox to empty", 2000, () => (inboxLeft().length === 0 ? true : null));
    expect(existsSync(join(sb.home, "assets", f.id, "original.png"))).toBe(true);
  });

  test("the sidecar named after the whole file name pairs too", async () => {
    await start(FAST);
    put("shot.png", fixture("vivid.png"));
    sidecar("shot.png.lightwell.json", { note: "full name form" });
    const f = await until("a frame", 5000, async () => (await frames())[0] ?? null);
    expect(f.note).toBe("full name form");
    expect(inboxLeft()).toEqual([]);
  });

  test("a file still being written for 3 seconds is ingested once, whole, and only after it stops growing", async () => {
    await start({ ...FAST, stableMs: 800, graceMs: 1000 });
    const file = join(inbox, "growing.png");
    const src = readFileSync(fixture("night.png"));
    const chunk = Math.ceil(src.length / 12);
    writeFileSync(file, src.subarray(0, chunk));
    for (let i = 1; i < 12; i++) {
      await Bun.sleep(250);
      appendFileSync(file, src.subarray(i * chunk, (i + 1) * chunk));
      expect(await frames()).toHaveLength(0);
    }
    const f = await until("the one frame", 6000, async () => (await frames())[0] ?? null);
    await Bun.sleep(1200);
    expect(await frames()).toHaveLength(1);
    expect(statSync(join(sb.home, "assets", f.id, "original.png")).size).toBe(src.length);
    expect(inboxLeft()).toEqual([]);
  });

  test("a placeholder asks iCloud for the file through the runner and is not ingested itself; the real file is, once", async () => {
    const asked: string[] = [];
    await start({ ...FAST, download: async (p) => void asked.push(p) });
    writeFileSync(join(inbox, "x.png.icloud"), "");
    writeFileSync(join(inbox, ".y.png.icloud"), "");
    await until("two download requests", 3000, () => (asked.length >= 2 ? true : null));
    expect(asked.map((p) => p.slice(inbox.length + 1)).sort()).toEqual(["x.png", "y.png"]);
    await Bun.sleep(600);
    expect(await frames()).toHaveLength(0);
    expect(asked).toHaveLength(2);

    rmSync(join(inbox, "x.png.icloud"));
    put("x.png", fixture("cool-clean.png"));
    const f = await until("the downloaded file", 5000, async () => (await frames())[0] ?? null);
    expect(f.captured_via).toBe("phone");
    await Bun.sleep(600);
    expect(await frames()).toHaveLength(1);
    expect(existsSync(join(inbox, ".y.png.icloud"))).toBe(true);
    expect(existsSync(join(inbox, "x.png"))).toBe(false);
  });

  test("a media file waits while the placeholder of its sidecar is still downloading", async () => {
    await start({ ...FAST, download: async () => {} });
    put("late.png", fixture("rose-flat.png"));
    writeFileSync(join(inbox, ".late.lightwell.json.icloud"), "");
    await Bun.sleep(1800);
    expect(await frames()).toHaveLength(0);
    rmSync(join(inbox, ".late.lightwell.json.icloud"));
    sidecar("late.lightwell.json", { note: "arrived after the placeholder" });
    const f = await until("the frame", 5000, async () => (await frames())[0] ?? null);
    expect(f.note).toBe("arrived after the placeholder");
  });

  test("a link shared on its own is a page frame with the note", async () => {
    await start(FAST);
    sidecar("share-1.lightwell.json", { url: "https://example.com/a-poster", note: "check the type" });
    const f = await until("a frame", 5000, async () => (await frames())[0] ?? null);
    expect(f.type).toBe("page");
    expect(f.source.url).toBe("https://example.com/a-poster");
    expect(f.note).toBe("check the type");
    expect(f.captured_via).toBe("phone");
    expect(inboxLeft()).toEqual([]);
  });

  test("shared text is a text frame; a link with selected text keeps the text as the note", async () => {
    await start(FAST);
    sidecar("t1.lightwell.json", { text: "warm dusk menu idea from the train", note: "say it louder" });
    sidecar("t2.lightwell.json", { url: "https://example.com/essay", text: "the line I selected" });
    await until("two frames", 5000, async () => ((await frames()).length === 2 ? true : null));
    const all = await frames();
    const text = all.find((f) => f.type === "text")!;
    expect(text.note).toBe("say it louder");
    expect(readFileSync(text.path, "utf8")).toContain("warm dusk menu idea from the train");
    const page = all.find((f) => f.type === "page")!;
    expect(page.note).toBe("the line I selected");
  });

  test("a file with no sidecar is kept alone after the grace period; one with a broken sidecar is kept without a note", async () => {
    await start(FAST);
    put("alone.png", fixture("night.png"));
    const t0 = Date.now();
    await until("the frame", 5000, async () => (await frames())[0] ?? null);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(600);
    put("broken.png", fixture("vivid.png"));
    sidecar("broken.lightwell.json", "{not json");
    await until("the second frame", 5000, async () => ((await frames()).length === 2 ? true : null));
    expect((await frames()).every((f) => f.note === undefined || f.note === null)).toBe(true);
    await until("the inbox to empty", 2000, () => (inboxLeft().length === 0 ? true : null));
  });

  test("a sidecar that arrives before its file waits for it", async () => {
    await start(FAST);
    sidecar("early.lightwell.json", { url: "https://example.com/not-a-frame", note: "waited for the picture" });
    await Bun.sleep(450);
    put("early.png", fixture("rose-flat.png"));
    const f = await until("the frame", 5000, async () => (await frames())[0] ?? null);
    await Bun.sleep(1200);
    const all = await frames();
    expect(all).toHaveLength(1);
    expect(f.type).toBe("image");
    expect(f.note).toBe("waited for the picture");
  });

  test("the same share twice leaves one frame and an empty inbox", async () => {
    await start(FAST);
    put("one.png", fixture("rose-flat.png"));
    await until("first frame", 5000, async () => (await frames())[0] ?? null);
    put("two.png", fixture("rose-flat.png"));
    await until("second file removed", 5000, () => (inboxLeft().length === 0 ? true : null));
    expect(await frames()).toHaveLength(1);
  });

  test("a library that cannot be written queues the share, with its note, and removes it from the inbox", async () => {
    mkdirSync(join(sb.home, "assets"), { recursive: true });
    chmodSync(join(sb.home, "assets"), 0o500);
    await start(FAST);
    put("queued.png", fixture("rose-flat.png"));
    sidecar("queued.lightwell.json", { note: "kept for later" });
    await until("the inbox to empty", 8000, () => (inboxLeft().length === 0 ? true : null));
    const jobs = readdirSync(join(sb.state, "queue")).filter((n) => n.endsWith(".json"));
    expect(jobs).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(sb.state, "queue", jobs[0]!), "utf8")).input).toMatchObject({ kind: "file", via: "phone", note: "kept for later" });
    chmodSync(join(sb.home, "assets"), 0o700);
    const f = await until("the queued frame", 8000, async () => (await frames())[0] ?? null);
    expect(f.captured_via).toBe("phone");
    expect(f.note).toBe("kept for later");
  });

  test("a folder that does not exist yet is not created, and is picked up when it appears", async () => {
    await start(FAST, false);
    await Bun.sleep(400);
    expect(existsSync(inbox)).toBe(false);
    mkdirSync(inbox);
    put("later.png", fixture("vivid.png"));
    const f = await until("the frame", 6000, async () => (await frames())[0] ?? null);
    expect(f.captured_via).toBe("phone");
  });

  test("dotfiles, partial downloads and sub folders are left alone", async () => {
    await start(FAST);
    writeFileSync(join(inbox, ".DS_Store"), "x");
    writeFileSync(join(inbox, "a.png.crdownload"), "x");
    mkdirSync(join(inbox, "sub"));
    writeFileSync(join(inbox, "sub", "b.png"), "x");
    await Bun.sleep(1500);
    expect(await frames()).toHaveLength(0);
    expect(inboxLeft()).toEqual([".DS_Store", "a.png.crdownload", "sub"]);
  });

  test("with no folder set the daemon in a sandbox watches nothing", async () => {
    delete process.env.TASTE_PHONE_INBOX;
    td = await startTestDaemon(sb);
    expect(existsSync(inbox)).toBe(false);
    expect(resolvePhoneInbox(td.paths, {}).dir).toBeNull();
  });
});

describe("where the inbox is and whether it can be read", () => {
  const paths = () => ({ library: join(sb.home), state: sb.state, cache: sb.cache, logs: sb.logs });

  test("TASTE_PHONE_INBOX wins, an explicit config value comes next, a sandbox or a non default state folder is left isolated", () => {
    expect(resolvePhoneInbox(paths(), { TASTE_PHONE_INBOX: "/tmp/p", TASTE_HOME: "/x" })).toEqual({ dir: "/tmp/p", source: "env" });
    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ phone_inbox: "/tmp/from-config" }));
    expect(resolvePhoneInbox(paths(), { TASTE_HOME: "/x" })).toEqual({ dir: "/tmp/from-config", source: "config" });
    rmSync(join(sb.state, "config.json"));
    expect(resolvePhoneInbox(paths(), { TASTE_STATE: "/x" })).toEqual({ dir: null, source: "isolated" });
    expect(resolvePhoneInbox(paths(), {})).toEqual({ dir: null, source: "isolated" });
  });

  test("only a normal install (default state and cache folders, nothing overridden) falls back to the iCloud Drive folder", () => {
    const home = join(sb.root, "fakehome");
    const normal = { library: join(home, "Taste"), state: defaultStateDir(home), cache: defaultCacheDir(home), logs: join(home, "Library", "Logs", "Lightwell") };
    const real = resolvePhoneInbox(normal, {}, undefined, home);
    expect(real).toEqual({ dir: join(home, "Library", "Mobile Documents", "com~apple~CloudDocs", "Lightwell Inbox"), source: "default" });
    expect(resolvePhoneInbox(normal, { TASTE_HOME: "/x" }, undefined, home).source).toBe("isolated");
    expect(existsSync(join(home, "Library"))).toBe(false);
  });

  test("ok, missing and blocked", () => {
    mkdirSync(inbox);
    writeFileSync(join(inbox, "a.png"), "x");
    writeFileSync(join(inbox, ".DS_Store"), "x");
    expect(probePhoneInbox({ dir: inbox, source: "env" })).toMatchObject({ status: "ok", waiting: 1 });
    expect(probePhoneInbox({ dir: join(sb.state, "nope"), source: "env" }).status).toBe("missing");
    expect(probePhoneInbox({ dir: null, source: "isolated" })).toMatchObject({ status: "missing", path: null });
    chmodSync(inbox, 0o000);
    const blocked = probePhoneInbox({ dir: inbox, source: "env" });
    chmodSync(inbox, 0o700);
    expect(blocked.status).toBe("blocked");
    expect(blocked.detail).toContain("Full Disk Access");
  });

  test("taste doctor reports the phone inbox in a sandbox and with a folder set", async () => {
    const plain = await taste(sb, ["doctor", "--json"]);
    expect(plain.json().phone_inbox.status).toMatch(/^(ok|missing|blocked)$/);
    expect(plain.json().phone_inbox.source).toBe("isolated");
    mkdirSync(inbox);
    const set = await taste(sb, ["doctor", "--json"], { env: { TASTE_PHONE_INBOX: inbox } });
    expect(set.json().phone_inbox).toMatchObject({ status: "ok", path: inbox, source: "env" });
    const text = await taste(sb, ["doctor"], { env: { TASTE_PHONE_INBOX: join(sb.state, "absent") } });
    expect(text.stdout).toMatch(/^phone\s+missing\s/m);
    chmodSync(inbox, 0o000);
    const blocked = await taste(sb, ["doctor", "--json"], { env: { TASTE_PHONE_INBOX: inbox } });
    chmodSync(inbox, 0o700);
    expect(blocked.json().phone_inbox.status).toBe("blocked");
    expect(blocked.code).toBe(0);
    expect(blocked.json().warnings.join("\n")).toContain("phone inbox");
  });
});

describe("the short .lightwell.txt format", () => {
  const txt = (name: string, body: string) => writeFileSync(join(inbox, name), body);

  test("a txt with one link is a page frame", async () => {
    await start(FAST);
    txt("lw-20261010-101500.lightwell.txt", "https://example.com/a-poster\n");
    const f = await until("a frame", 5000, async () => (await frames())[0] ?? null);
    expect(f.type).toBe("page");
    expect(f.source.url).toBe("https://example.com/a-poster");
    expect(f.captured_via).toBe("phone");
    await until("the inbox to empty", 2000, () => (inboxLeft().length === 0 ? true : null));
  });

  test("a txt with any other text is a text frame", async () => {
    await start(FAST);
    txt("lw-20261010-101600.lightwell.txt", "warm dusk menu idea\nfrom the train, https://example.com/x");
    const f = await until("a frame", 5000, async () => (await frames())[0] ?? null);
    expect(f.type).toBe("text");
    expect(readFileSync(f.path, "utf8")).toContain("warm dusk menu idea");
    expect(f.captured_via).toBe("phone");
    expect(inboxLeft()).toEqual([]);
  });

  test("a bare photo with no sidecar of any kind is kept", async () => {
    await start(FAST);
    put("lw-20261010-101700.png", fixture("rose-flat.png"));
    const f = await until("a frame", 5000, async () => (await frames())[0] ?? null);
    expect(f.type).toBe("image");
    expect(f.captured_via).toBe("phone");
    expect(f.note === undefined || f.note === null).toBe(true);
    await until("the inbox to empty", 2000, () => (inboxLeft().length === 0 ? true : null));
  });

  test("a txt with the photo's name is its note", async () => {
    await start(FAST);
    put("lw-20261010-101800.png", fixture("vivid.png"));
    txt("lw-20261010-101800.lightwell.txt", "the type on this one");
    const f = await until("a frame", 5000, async () => (await frames())[0] ?? null);
    await Bun.sleep(900);
    expect(await frames()).toHaveLength(1);
    expect(f.type).toBe("image");
    expect(f.note).toBe("the type on this one");
    expect(inboxLeft()).toEqual([]);
  });

  test("a binary or non UTF-8 txt is skipped with a reason, and a photo paired with one is kept without a note", async () => {
    const lines: string[] = [];
    mkdirSync(inbox, { recursive: true });
    process.env.TASTE_PHONE_INBOX = inbox;
    td = await startTestDaemon(sb, { phoneInbox: FAST, log: (m: string) => void lines.push(m) });
    writeFileSync(join(inbox, "lw-bin.lightwell.txt"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0xff, 0xfe]));
    writeFileSync(join(inbox, "lw-latin.lightwell.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0xff]));
    put("lw-pair.png", fixture("vivid.png"));
    writeFileSync(join(inbox, "lw-pair.lightwell.txt"), Buffer.from([0x00, 0xff, 0x00]));
    const f = await until("the photo", 6000, async () => (await frames())[0] ?? null);
    await Bun.sleep(1200);
    const all = await frames();
    expect(all).toHaveLength(1);
    expect(f.type).toBe("image");
    expect(f.note === undefined || f.note === null).toBe(true);
    expect(inboxLeft()).toEqual(["lw-bin.lightwell.txt", "lw-latin.lightwell.txt"]);
    expect(lines.join("\n")).toContain("lw-bin.lightwell.txt is not UTF-8 text");
  });

  test("the older JSON sidecar still works beside the new format", async () => {
    await start(FAST);
    put("lw-old.png", fixture("night.png"));
    sidecar("lw-old.lightwell.json", { note: "old recipe", url: "https://example.com/old" });
    txt("lw-new.lightwell.txt", "https://example.com/new");
    await until("two frames", 6000, async () => ((await frames()).length === 2 ? true : null));
    const all = await frames();
    expect(all.find((f) => f.type === "image")!.note).toBe("old recipe");
    expect(all.find((f) => f.type === "page")!.source.url).toBe("https://example.com/new");
    expect(inboxLeft()).toEqual([]);
  });

  test("both watched folders are read when TASTE_PHONE_INBOX lists them", async () => {
    const second = join(sb.state, "phone-shortcuts");
    mkdirSync(inbox, { recursive: true });
    mkdirSync(second, { recursive: true });
    process.env.TASTE_PHONE_INBOX = `${inbox}:${second}`;
    td = await startTestDaemon(sb, { phoneInbox: FAST });
    txt("lw-a.lightwell.txt", "https://example.com/first-folder");
    writeFileSync(join(second, "lw-b.lightwell.txt"), "https://example.com/second-folder");
    put("lw-c.png", fixture("rose-flat.png"));
    copyFileSync(fixture("vivid.png"), join(second, "lw-d.png"));
    await until("four frames", 8000, async () => ((await frames()).length === 4 ? true : null));
    expect(inboxLeft()).toEqual([]);
    expect(readdirSync(second)).toEqual([]);
  });
});

describe("short format helpers and the folder list", () => {
  test("parseTextShare: one http(s) line is a link, anything else is text, blank is nothing", () => {
    expect(parseTextShare("https://a.b/c\n")).toEqual({ url: "https://a.b/c" });
    expect(parseTextShare("  http://a.b  ")).toEqual({ url: "http://a.b" });
    expect(parseTextShare("see https://a.b/c")).toEqual({ text: "see https://a.b/c" });
    expect(parseTextShare("https://a.b\nsecond line")).toEqual({ text: "https://a.b\nsecond line" });
    expect(parseTextShare("ftp://a.b")).toEqual({ text: "ftp://a.b" });
    expect(parseTextShare(" \n ")).toBeNull();
  });

  test("a media file looks for JSON companions first, then the txt ones", () => {
    expect(companionNamesFor("lw-1.png")).toEqual(["lw-1.png.lightwell.json", "lw-1.lightwell.json", "lw-1.png.lightwell.txt", "lw-1.lightwell.txt"]);
  });

  test("a normal install watches iCloud Drive and the Shortcuts folder; explicit settings replace both", () => {
    const home = join(sb.root, "fakehome2");
    const normal = { library: join(home, "Taste"), state: defaultStateDir(home), cache: defaultCacheDir(home), logs: join(home, "Library", "Logs", "Lightwell") };
    const base = join(home, "Library", "Mobile Documents");
    const list = resolvePhoneInboxes(normal, {}, undefined, home);
    expect(list.map((t) => t.dir)).toEqual([join(base, "com~apple~CloudDocs", "Lightwell Inbox"), join(base, "iCloud~is~workflow~my~workflows", "Documents", "Lightwell Inbox")]);
    expect(list.every((t) => t.source === "default")).toBe(true);
    expect(resolvePhoneInbox(normal, {}, undefined, home)).toEqual(list[0]!);
    expect(resolvePhoneInboxes(normal, { TASTE_PHONE_INBOX: "/tmp/a:/tmp/b" }, undefined, home)).toEqual([
      { dir: "/tmp/a", source: "env" },
      { dir: "/tmp/b", source: "env" },
    ]);
    expect(resolvePhoneInboxes(normal, { TASTE_HOME: "/x" }, undefined, home)).toEqual([{ dir: null, source: "isolated" }]);
    expect(existsSync(join(home, "Library"))).toBe(false);
  });

  test("phone.shortcut_url is read from config.json even though the config loader drops unknown keys", () => {
    const p = { library: sb.home, state: sb.state, cache: sb.cache, logs: sb.logs };
    expect(readShortcutUrl(p)).toBeNull();
    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ phone: { shortcut_url: " https://www.icloud.com/shortcuts/abc123 " } }));
    expect(readShortcutUrl(p)).toBe("https://www.icloud.com/shortcuts/abc123");
    writeFileSync(join(sb.state, "config.json"), JSON.stringify({ phone: { shortcut_url: "javascript:alert(1)" } }));
    expect(readShortcutUrl(p)).toBeNull();
    for (const bad of ["https://example.com/shortcuts/abc", "http://www.icloud.com/shortcuts/abc", "https://www.icloud.com/other"]) {
      writeFileSync(join(sb.state, "config.json"), JSON.stringify({ phone: { shortcut_url: bad } }));
      expect(readShortcutUrl(p)).toBeNull();
    }
  });

  test("recipe-lint passes the README and fails a recipe with a dash or a missing Otherwise", async () => {
    const run = async (file: string) => {
      const p = Bun.spawn(["bun", "scripts/recipe-lint.ts", file], { cwd: join(import.meta.dir, "..", ".."), stdout: "pipe", stderr: "pipe" });
      return { out: await new Response(p.stdout).text(), code: await p.exited };
    };
    const ok = await run("integrations/ios/README.md");
    expect(ok.out).toContain("recipe PASS");
    expect(ok.code).toBe(0);

    const dir = join(sb.root, "lint");
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(import.meta.dir, "..", "..", "integrations", "ios", "sidecar.schema.json"), join(dir, "sidecar.schema.json"));
    const md = readFileSync(join(import.meta.dir, "..", "..", "integrations", "ios", "README.md"), "utf8");
    writeFileSync(join(dir, "dash.md"), md.replace("Build one Shortcut", `Build one Shortcut ${String.fromCharCode(0x2014)}`));
    writeFileSync(join(dir, "noelse.md"), md.replace(/^6\. Otherwise:\n/m, "6. Continue:\n"));
    const dash = await run(join(dir, "dash.md"));
    expect(dash.code).toBe(1);
    expect(dash.out).toContain("dash");
    const noelse = await run(join(dir, "noelse.md"));
    expect(noelse.code).toBe(1);
    expect(noelse.out).toContain("Otherwise");
  });
});

describe("sidecar parsing", () => {
  test("keeps the four keys, trims, ignores the rest and bad dates", () => {
    expect(parseSidecar(JSON.stringify({ url: " https://a.b/c ", text: "t", note: "n", captured_at: "2026-10-01T10:00:00Z", extra: 1 }))).toEqual({ url: "https://a.b/c", text: "t", note: "n", captured_at: "2026-10-01T10:00:00Z" });
    expect(parseSidecar(JSON.stringify({ note: "", captured_at: "yesterday", url: 5 }))).toEqual({});
    expect(parseSidecar("[]")).toBeNull();
    expect(parseSidecar("{nope")).toBeNull();
  });

  test("a media file looks for its sidecar by full name and by stem", () => {
    expect(sidecarNameFor("a.b.png")).toEqual(["a.b.png.lightwell.json", "a.b.lightwell.json"]);
    expect(sidecarNameFor("noext")).toEqual(["noext.lightwell.json"]);
  });
});
