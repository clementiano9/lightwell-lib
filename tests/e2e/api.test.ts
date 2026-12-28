// @dr DR-17, DR-18, DR-20, DR-21, DR-33
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFrameText } from "../../src/core/frame.ts";
import { startTestDaemon, raw, type TestDaemon } from "../daemon-helpers.ts";
import { fixture, sandbox, type Sandbox } from "../helpers.ts";
import { storeVector } from "../../src/search/vectors.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
let td: TestDaemon;

beforeAll(async () => {
  sb = sandbox();
  td = await startTestDaemon(sb);
});
afterAll(async () => {
  await td.stop();
  sb.cleanup();
});

const readFm = (path: string) => parseFrameText(readFileSync(path, "utf8")).fm;
const keep = async (body: Record<string, unknown>) => (await td.send("POST", "/api/clips", body)).json();

describe("GET /health and /auth", () => {
  test("health shape", async () => {
    const r = await raw(td.port, { path: "/health" });
    expect(r.status).toBe(200);
    const h = r.json();
    expect(h.ok).toBe(true);
    expect(typeof h.version).toBe("string");
    expect(h.uptime_ms).toBeGreaterThanOrEqual(0);
    expect(h.queue).toMatchObject({ retry: 0, stuck: 0 });
  });
});

describe("POST /api/clips", () => {
  test("text, url, file path and base64 image all become latent frames with a mark", async () => {
    const text = await td.send("POST", "/api/clips", { kind: "text", text: "grainy dusk menu idea", title: "dusk menu", note: "for the game", for: "fox", via: "mcp" });
    expect(text.status).toBe(202);
    const t = text.json();
    expect(t).toMatchObject({ state: "latent", type: "text", duplicate: false, title: "dusk menu" });
    expect(t.mark).toEqual({ label: "kept · fresh", ledge: "fresh", thumb_data_url: null });
    const fm = readFm(t.path);
    expect(fm).toMatchObject({ title_by: "owner", note: "for the game", for: "fox", captured_via: "mcp" });

    const url = await td.send("POST", "/api/clips", { kind: "url", url: "https://www.example.com/work/poster" });
    expect(url.status).toBe(202);
    expect(url.json().type).toBe("page");

    const file = await td.send("POST", "/api/clips", { kind: "file", path: fixture("dusk-grain.png") });
    expect(file.status).toBe(202);
    const f = file.json();
    expect(f.type).toBe("image");
    expect(f.mark.label).toBe("kept · fresh");
    expect(f.mark.thumb_data_url).toMatch(/^data:image\/jpeg;base64,/);
    expect(f.mark.thumb_data_url.length).toBeLessThan(33000);

    const b64 = readFileSync(fixture("cool-clean.png")).toString("base64");
    const img = await td.send("POST", "/api/clips", { kind: "image_b64", data_b64: b64, mime: "image/png", name: "paste.png" });
    expect(img.status).toBe(202);
    expect(img.json().type).toBe("image");
    expect(img.json().title).toBe("paste");
  });

  test("mark:false skips the thumbnail and keeps the label; the default still builds it", async () => {
    const off = await td.send("POST", "/api/clips", { kind: "file", path: fixture("rose-flat.png"), mark: false });
    expect(off.status).toBe(202);
    expect(off.json().mark).toEqual({ label: "kept · fresh", ledge: "fresh", thumb_data_url: null });
    const on = await td.send("POST", "/api/clips", { kind: "file", path: fixture("vivid.png"), via: "cli" });
    expect(on.json().mark.thumb_data_url).toMatch(/^data:image\/jpeg;base64,/);
  });

  test("the same bytes or URL within five minutes are a duplicate (200)", async () => {
    const first = await td.send("POST", "/api/clips", { kind: "file", path: fixture("night.png") });
    expect(first.status).toBe(202);
    const again = await td.send("POST", "/api/clips", { kind: "file", path: fixture("night.png") });
    expect(again.status).toBe(200);
    expect(again.json()).toMatchObject({ duplicate: true, uid: first.json().uid });
    expect(again.json().mark.label).toBe("already kept");
    const u1 = await td.send("POST", "/api/clips", { url: "https://dup.example.com/a#one" });
    const u2 = await td.send("POST", "/api/clips", { url: "https://dup.example.com/a#two" });
    expect(u2.status).toBe(200);
    expect(u2.json().uid).toBe(u1.json().uid);
  });

  test("an Idempotency-Key replays the first answer", async () => {
    const send = () => td.send("POST", "/api/clips", { kind: "text", text: "idempotent thing" }, { "idempotency-key": "k-1" });
    const a = await send();
    const b = await send();
    expect(b.json().uid).toBe(a.json().uid);
    expect(b.status).toBe(a.status);
    expect(b.headers["idempotent-replay"]).toBe("true");
  });

  test("bad requests are 4xx with a reason", async () => {
    expect((await td.send("POST", "/api/clips", {})).status).toBe(400);
    expect((await td.send("POST", "/api/clips", { kind: "text", text: "  " })).status).toBe(400);
    expect((await td.send("POST", "/api/clips", { kind: "file", path: "relative.png" })).status).toBe(400);
    expect((await td.send("POST", "/api/clips", { kind: "file", path: "/nonexistent/x.png" })).status).toBe(404);
    expect((await td.send("POST", "/api/clips", { kind: "url", url: "ftp://x" })).status).toBe(400);
    expect((await td.send("POST", "/api/clips", { kind: "nope" })).status).toBe(400);
    expect((await td.send("POST", "/api/clips", { kind: "text", text: "x", via: "carrier-pigeon" })).status).toBe(400);
    const wrongType = await raw(td.port, { method: "POST", path: "/api/clips", headers: { authorization: `Bearer ${td.token}`, "x-lightwell": "1", "content-type": "text/plain" }, body: "hi" });
    expect(wrongType.status).toBe(415);
    const body = (await td.send("POST", "/api/clips", {})).json();
    expect(body.error).toBe("bad_request");
  });

  test("every route that changes something turns away a non-JSON body, also when it never reads one", async () => {
    const headers = (type?: string) => ({ authorization: `Bearer ${td.token}`, "x-lightwell": "1", ...(type ? { "content-type": type } : {}) });
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/octet-stream", "text/plain;charset=UTF-8"]) {
      const r = await raw(td.port, { method: "POST", path: "/api/reindex", headers: headers(type), body: "x=1" });
      expect(r.status, type).toBe(415);
      expect(r.json().error).toBe("unsupported_media_type");
    }
    expect((await raw(td.port, { method: "POST", path: "/api/reindex", headers: headers("text/plain") })).status).toBe(415);
    expect((await raw(td.port, { method: "DELETE", path: "/api/clips/NOPE", headers: headers("text/plain"), body: "x" })).status).toBe(415);
    expect((await raw(td.port, { method: "PATCH", path: "/api/clips/NOPE", headers: headers("text/html"), body: "<b>" })).status).toBe(415);
    // a body with no type at all is refused too; no body and no type is how a body-less action is sent
    expect((await raw(td.port, { method: "POST", path: "/api/reindex", headers: headers(), body: "{}" })).status).toBe(415);
    expect((await raw(td.port, { method: "POST", path: "/api/reindex", headers: headers() })).status).toBe(200);
    expect((await raw(td.port, { method: "POST", path: "/api/reindex", headers: headers("application/json"), body: "{}" })).status).toBe(200);
    expect((await raw(td.port, { method: "POST", path: "/api/reindex", headers: headers("application/json; charset=utf-8"), body: "{}" })).status).toBe(200);
    // authentication is checked first: a wrong type does not tell an unauthenticated caller anything
    expect((await raw(td.port, { method: "POST", path: "/api/reindex", headers: { "x-lightwell": "1", "content-type": "text/plain" }, body: "x" })).status).toBe(401);
    expect((await raw(td.port, { method: "POST", path: "/api/reindex", headers: { authorization: `Bearer ${td.token}`, "content-type": "text/plain" }, body: "x" })).status).toBe(403);
    // reads are not affected
    expect((await raw(td.port, { path: "/api/clips", headers: headers("text/plain") })).status).toBe(200);
  });
});

describe("GET /api/clips", () => {
  test("lists newest first with a cursor, filters, and never a total", async () => {
    for (let i = 0; i < 5; i++) await keep({ kind: "text", text: `listing frame ${i}`, title: `listing ${i}` });
    const page1 = (await td.get("/api/clips?limit=2")).json();
    expect(Object.keys(page1).sort()).toEqual(["items", "next"]);
    expect(page1.items).toHaveLength(2);
    expect(page1.next).toBeTruthy();
    expect("total" in page1).toBe(false);
    const page2 = (await td.get(`/api/clips?limit=2&cursor=${page1.next}`)).json();
    expect(page2.items[0].uid).not.toBe(page1.items[0].uid);
    expect(page2.items.every((i: any) => !page1.items.some((j: any) => j.uid === i.uid))).toBe(true);
    const fresh = (await td.get("/api/clips?ledge=fresh&type=text&limit=100")).json();
    expect(fresh.items.every((i: any) => i.type === "text" && ["latent", "developing"].includes(i.state))).toBe(true);
    expect((await td.get("/api/clips?state=failed")).json().items).toEqual([]);
    expect((await td.get("/api/clips?ledge=deep")).json().items).toEqual([]);
    expect((await td.get("/api/clips?ledge=sideways")).status).toBe(400);
    expect((await td.get("/api/clips?type=nope")).status).toBe(400);
    expect((await td.get("/api/clips?limit=abc")).status).toBe(400);
    const item = page1.items[0];
    expect(item.urls).toEqual({ thumb: null, original: null, full: null, extra: [] });
    expect(item.id).toBeTruthy();
  });
});

describe("GET and PATCH /api/clips/:uid", () => {
  test("a frame comes back with its body sections and asset URLs", async () => {
    const made = await keep({ kind: "file", path: fixture("rose-flat.png"), title: "rose flat" });
    const got = (await td.get(`/api/clips/${made.uid}`)).json();
    expect(got).toMatchObject({ uid: made.uid, id: made.id, title: "rose flat", type: "image" });
    expect(got.urls.original).toBe(`/assets/${made.id}/original.png`);
    expect(got.sections).toEqual({ text: "", text_seen: "", transcript: "", page: "", owner: "" });
    expect((await td.get(`/api/clips/${made.id}`)).json().uid).toBe(made.uid);
    expect((await td.get("/api/clips/01ZZZZZZZZZZZZZZZZZZZZZZZZ")).status).toBe(404);
    expect((await td.get("/api/clips/..%2Fetc")).status).toBe(404);
  });

  test("an edit writes the frame file", async () => {
    const made = await keep({ kind: "text", text: "to edit", title: "to edit" });
    const res = await td.send("PATCH", `/api/clips/${made.uid}`, {
      note: "pencil note",
      for: "fox",
      context: "saved while playing",
      tags_add: ["card", "rose"],
      strips_add: ["Dusk and grain"],
      cloud: "on",
    });
    expect(res.status).toBe(200);
    const fm = readFm(made.path);
    expect(fm).toMatchObject({ note: "pencil note", for: "fox", tags_owner: ["card", "rose"], tags: ["card", "rose"], strips: ["dusk-and-grain"], cloud: "on" });
    expect(fm.source.context).toBe("saved while playing");
    expect(existsSync(join(sb.home, "strips", "dusk-and-grain.md"))).toBe(true);
    expect(res.json().note).toBe("pencil note");

    const retitle = await td.send("PATCH", `/api/clips/${made.uid}`, { title: "A better name", tags_remove: ["rose"], strips_remove: ["dusk-and-grain"], note: null, cloud: "off" });
    expect(retitle.status).toBe(200);
    const after = parseFrameText(readFileSync(made.path, "utf8"));
    expect(after.fm).toMatchObject({ title: "A better name", title_by: "owner", tags_owner: ["card"], strips_removed: ["dusk-and-grain"], cloud: "off" });
    expect(after.fm.note).toBeUndefined();
    expect(after.body.startsWith("# A better name\n")).toBe(true);
  });

  test("opened is recorded for the shelf and never touches state", async () => {
    const made = await keep({ kind: "text", text: "open me", title: "open me" });
    await td.send("PATCH", `/api/clips/${made.uid}`, { opened: true });
    const second = (await td.send("PATCH", `/api/clips/${made.uid}`, { opened: true })).json();
    expect(second.seen.opened).toBe(2);
    expect(second.seen.last_opened).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(second.state).toBe("latent");
  });

  test("daemon-owned and unknown keys are refused, an eighth owner tag is a conflict", async () => {
    const made = await keep({ kind: "text", text: "strict", title: "strict" });
    for (const body of [{ state: "fixed" }, { uid: "x" }, { palette_by: "owner" }, { nothing: 1 }]) {
      expect((await td.send("PATCH", `/api/clips/${made.uid}`, body)).status).toBe(400);
    }
    expect((await td.send("PATCH", `/api/clips/${made.uid}`, { cloud: "maybe" })).status).toBe(400);
    expect((await td.send("PATCH", `/api/clips/${made.uid}`, { title: " " })).status).toBe(400);
    const seven = ["a1", "b2", "c3", "d4", "e5", "f6", "g7"];
    expect((await td.send("PATCH", `/api/clips/${made.uid}`, { tags_add: seven })).status).toBe(200);
    const eighth = await td.send("PATCH", `/api/clips/${made.uid}`, { tags_add: ["h8"] });
    expect(eighth.status).toBe(409);
    expect(readFm(made.path).tags_owner).toEqual(seven);
  });
});

describe("POST /api/clips/:uid/full-media", () => {
  test("needs confirmation, and the pipeline", async () => {
    const made = await keep({ kind: "url", url: "https://www.youtube.com/watch?v=abc" });
    expect((await td.send("POST", `/api/clips/${made.uid}/full-media`, {})).status).toBe(400);
    expect((await td.send("POST", `/api/clips/${made.uid}/full-media`, { confirm: false })).status).toBe(400);
    expect((await td.send("POST", `/api/clips/${made.uid}/full-media`, { confirm: true })).status).toBe(501);
  });

  test("with an enricher that can do it, confirmed requests are accepted (202)", async () => {
    const sb2 = sandbox();
    const calls: string[] = [];
    const t2 = await startTestDaemon(sb2, {
      enricher: { name: "stub", enrich: async () => {}, fullMedia: async (_p, rel) => void calls.push(rel) },
    });
    try {
      const made = (await t2.send("POST", "/api/clips", { kind: "url", url: "https://www.youtube.com/watch?v=abc" })).json();
      const r = await t2.send("POST", `/api/clips/${made.uid}/full-media`, { confirm: true });
      expect(r.status).toBe(202);
      await Bun.sleep(50);
      expect(calls).toEqual([`frames/${made.id}.md`]);
    } finally {
      await t2.stop();
      sb2.cleanup();
    }
  });
});

describe("DELETE /api/clips/:uid", () => {
  test("lets go into let-go/<id>/ and can be restored", async () => {
    const made = await keep({ kind: "file", path: fixture("vivid.png"), title: "vivid one" });
    const del = await td.send("DELETE", `/api/clips/${made.uid}`);
    expect(del.status).toBe(200);
    expect(del.json()).toMatchObject({ let_go: true, uid: made.uid, id: made.id });
    expect(existsSync(made.path)).toBe(false);
    expect(existsSync(join(sb.home, "assets", made.id))).toBe(false);
    expect(existsSync(join(sb.home, "let-go", made.id, `${made.id}.md`))).toBe(true);
    expect(existsSync(join(sb.home, "let-go", made.id, "assets", "original.png"))).toBe(true);
    expect((await td.get(`/api/clips/${made.uid}`)).status).toBe(404);
    expect((await td.get("/api/clips?limit=100")).json().items.some((i: any) => i.uid === made.uid)).toBe(false);

    const back = await td.send("POST", `/api/clips/${made.uid}/restore`);
    expect(back.status).toBe(200);
    expect(back.json().uid).toBe(made.uid);
    expect(existsSync(made.path)).toBe(true);
    expect(existsSync(join(sb.home, "assets", made.id, "original.png"))).toBe(true);
    expect(existsSync(join(sb.home, "let-go", made.id))).toBe(false);
    expect((await td.get(`/api/clips/${made.uid}`)).status).toBe(200);
    expect((await td.send("DELETE", "/api/clips/01ZZZZZZZZZZZZZZZZZZZZZZZZ")).status).toBe(404);
    expect((await td.send("POST", "/api/clips/01ZZZZZZZZZZZZZZZZZZZZZZZZ/restore")).status).toBe(404);
  });
});

describe("GET /api/search", () => {
  test("results carry the documented fields", async () => {
    seedFrame(td.paths, { title: "Dusk menu poster", fm: { mood: ["dusk", "grainy", "warm"], palette: ["#2a1f2e", "#d9a066"], tags: ["menu"] }, thumb: true });
    seedFrame(td.paths, { title: "Cool clean card", fm: { mood: ["cool", "clean"], palette: ["#cfe3f0"] } });
    td.handle.d.syncIfStale(0);
    const r = await td.get("/api/search?q=dusk%20menu");
    expect(r.status).toBe(200);
    const { results } = r.json();
    expect(results[0].title).toBe("Dusk menu poster");
    expect(Object.keys(results[0]).sort()).toEqual(["mood", "palette", "path", "score", "thumb", "thumb_url", "title", "type", "uid", "why"]);
    expect(results[0].thumb_url).toMatch(/^\/assets\/.+\/thumb\.jpg$/);
    expect(typeof results[0].why).toBe("string");
    expect((await td.get("/api/search?q=dusk&limit=1")).json().results).toHaveLength(1);
    expect((await td.get("/api/search?q=dusk&type=text")).json().results.every((x: any) => x.type === "text")).toBe(true);
    expect((await td.get("/api/search?q=warm&temp=0.8&bright=0.4")).status).toBe(200);
    expect((await td.get("/api/search?q=x&temp=2")).status).toBe(400);
    expect((await td.get("/api/search")).status).toBe(400);
    expect((await td.get("/api/search?q=x&type=nope")).status).toBe(400);
    expect((await td.get("/api/search?like=01ZZZZZZZZZZZZZZZZZZZZZZZZ")).status).toBe(404);
  });

  test("look-alike search follows feature prints and says when a frame has none", async () => {
    const a = seedFrame(td.paths, { title: "Look A", fm: { mood: ["dusk", "warm"] } });
    const b = seedFrame(td.paths, { title: "Look B", fm: { mood: ["dusk", "warm"] } });
    const c = seedFrame(td.paths, { title: "Look C", fm: { mood: ["cool", "clean"] } });
    const bare = seedFrame(td.paths, { title: "Look bare", fm: { mood: ["cool", "clean"] } });
    td.handle.d.syncIfStale(0);
    const db = td.handle.d.db;
    storeVector(db, a.uid, "image", "test", new Float32Array([1, 0, 0]));
    storeVector(db, b.uid, "image", "test", new Float32Array([0.9, 0.1, 0]));
    storeVector(db, c.uid, "image", "test", new Float32Array([0, 0, 1]));
    const r = await td.get(`/api/search?like=${a.uid}&limit=2`);
    expect(r.status).toBe(200);
    const { results } = r.json();
    expect(results.map((x: any) => x.uid)).toEqual([b.uid, c.uid]);
    expect(results[0].why).toBe("similar look");
    expect((await td.get(`/api/search?like=${bare.uid}`)).status).toBe(409);
  });
});

describe("digest, sheets and feedback", () => {
  test("a design prompt gets a saved sheet, a code prompt gets nothing", async () => {
    for (const [title, mood] of [
      ["Warm landing hero page", ["warm", "soft"]],
      ["Warm landing hero grain", ["grainy", "dusk"]],
      ["Warm landing hero dusk", ["dusk", "warm"]],
    ] as const) seedFrame(td.paths, { title, fm: { mood: [...mood], palette: ["#2a1f2e", "#d9a066", "#f2d9b8"] }, thumb: true });
    td.handle.d.syncIfStale(0);

    const design = await td.send("POST", "/api/digest", { prompt: "design a warm landing page hero", harness: "claude-code", event: "UserPromptSubmit", session: "s1", cwd: "/tmp" });
    expect(design.status).toBe(200);
    const dg = design.json();
    expect(dg.gated).toBe(true);
    expect(dg.sheet_id).toMatch(/^s-\d{8}-\d{6}-[a-z2-7]{4}$/);
    expect(dg.text.split("\n")[0]).toMatch(/^Lightwell: \d+ references?, run `taste why`$/);
    expect(dg.chars).toBe(dg.text.length);
    expect(dg.chars).toBeLessThan(8000);
    expect(dg.frames.length).toBeGreaterThanOrEqual(3);
    for (const k of ["uid", "title", "why", "path"]) expect(typeof dg.frames[0][k]).toBe("string");

    const code = await td.send("POST", "/api/digest", { prompt: "fix the failing sql migration in the users table", harness: "claude-code", event: "UserPromptSubmit" });
    expect(code.json<any>()).toEqual({ gated: false, text: "", sheet_id: null, frames: [], chars: 0 });

    const cli = await td.send("POST", "/api/digest", { prompt: "warm dusk menu notes", harness: "cli", save: false });
    expect(cli.json().gated).toBe(false);
    expect(cli.json().text).toContain("Lightwell:");
    expect(cli.json().sheet_id).toBeTruthy();

    expect((await td.send("POST", "/api/digest", {})).status).toBe(400);
    expect((await td.send("POST", "/api/digest", { prompt: "x", harness: "vim" })).status).toBe(400);

    const list = (await td.get("/api/sheets")).json();
    expect(list.items.some((s: any) => s.id === dg.sheet_id)).toBe(true);
    expect(list.items.some((s: any) => s.id === cli.json().sheet_id)).toBe(false);
    const one = (await td.get(`/api/sheets/${dg.sheet_id}`)).json();
    expect(one).toMatchObject({ id: dg.sheet_id, harness: "claude-code", event: "UserPromptSubmit", session: "s1", task_head: "design a warm landing page hero" });
    expect(one.stamp).toMatch(/^Lightwell: /);
    expect(one.text).toBe(dg.text);
    expect(one.frames).toHaveLength(dg.frames.length);
    expect(one.frames[0]).toMatchObject({ rank: 1, uid: dg.frames[0].uid, available: true, verdict: null });
    expect((await td.get("/api/sheets/s-20200101-000000-aaaa")).status).toBe(404);
    expect((await td.get("/api/sheets/not-a-sheet")).status).toBe(404);
    expect(existsSync(one.path)).toBe(true);

    // feedback: one verdict per frame per sheet, switching moves the count
    const uid = one.frames[0].uid as string;
    const file = join(sb.home, "frames", `${(await td.get(`/api/clips/${uid}`)).json().id}.md`);
    const used = await td.send("POST", "/api/feedback", { uid, verdict: "used", sheet_id: dg.sheet_id });
    expect(used.status).toBe(200);
    expect(used.json().feedback).toMatchObject({ used: 1, not_this: 0 });
    expect((await td.send("POST", "/api/feedback", { uid, verdict: "used", sheet_id: dg.sheet_id })).json().feedback.used).toBe(1);
    const flipped = await td.send("POST", "/api/feedback", { uid, verdict: "not_this", sheet_id: dg.sheet_id });
    expect(flipped.json().feedback).toMatchObject({ used: 0, not_this: 1 });
    expect(readFm(file).feedback).toMatchObject({ used: 0, not_this: 1 });
    expect((await td.get(`/api/sheets/${dg.sheet_id}`)).json().frames[0].verdict).toBe("not_this");
    const loose = await td.send("POST", "/api/feedback", { uid, verdict: "used" });
    expect(loose.json().feedback.used).toBe(1);
    expect((await td.send("POST", "/api/feedback", { uid, verdict: "meh" })).status).toBe(400);
    expect((await td.send("POST", "/api/feedback", { verdict: "used" })).status).toBe(400);
    expect((await td.send("POST", "/api/feedback", { uid: "01ZZZZZZZZZZZZZZZZZZZZZZZZ", verdict: "used" })).status).toBe(404);
    expect((await td.send("POST", "/api/feedback", { uid, verdict: "used", sheet_id: "s-20200101-000000-aaaa" })).status).toBe(404);
  });
});

describe("strips", () => {
  test("create, list in ledge order, rename, pin and set members", async () => {
    const a = seedFrame(td.paths, { title: "Group member a" });
    const b = seedFrame(td.paths, { title: "Group member b" });
    td.handle.d.syncIfStale(0);
    const created = await td.send("POST", "/api/strips", { title: "Soft evenings", pinned: true, intro: "Soft light.", fixer: "grain, dusk light", members: [a.uid] });
    expect(created.status).toBe(201);
    expect(created.json()).toMatchObject({ slug: "soft-evenings", title: "Soft evenings", pinned: true, by: "owner", intro: "Soft light.", fixer: "grain, dusk light" });
    expect(readFm(a.file).strips).toEqual(["soft-evenings"]);
    expect((await td.send("POST", "/api/strips", { title: "Soft evenings" })).status).toBe(409);
    expect((await td.send("POST", "/api/strips", {})).status).toBe(400);
    expect((await td.send("POST", "/api/strips", { title: "Wordy", fixer: "one two three four five six seven eight nine ten eleven" })).status).toBe(400);

    const second = await td.send("POST", "/api/strips", { title: "Quiet cards", pinned: true });
    expect(second.json().order).toBeGreaterThan(created.json().order);
    const list = (await td.get("/api/strips")).json().items;
    expect(list.map((s: any) => s.slug).slice(0, 2)).toEqual(["soft-evenings", "quiet-cards"]);

    const patched = await td.send("PATCH", "/api/strips/soft-evenings", { title: "Soft, evenings", order: 9, members: [b.uid], intro: "New intro." });
    expect(patched.status).toBe(200);
    expect(patched.json()).toMatchObject({ slug: "soft-evenings", title: "Soft, evenings", order: 9, intro: "New intro." });
    expect(readFm(a.file).strips).toBeUndefined();
    expect(readFm(a.file).strips_removed).toEqual(["soft-evenings"]);
    expect(readFm(b.file).strips).toEqual(["soft-evenings"]);
    td.handle.d.syncIfStale(0);
    const members = (await td.get("/api/clips?strip=soft-evenings")).json().items;
    expect(members.map((m: any) => m.uid)).toEqual([b.uid]);
    expect((await td.get("/api/clips?ledge=pinned&limit=100")).json().items.some((m: any) => m.uid === b.uid)).toBe(true);
    expect((await td.get("/api/strips/soft-evenings")).json().title).toBe("Soft, evenings");
    expect((await td.get("/api/strips/nope")).status).toBe(404);
    expect((await td.send("PATCH", "/api/strips/nope", { title: "x" })).status).toBe(404);
    expect((await td.send("PATCH", "/api/strips/soft-evenings", { pinned: "yes" })).status).toBe(400);
    expect((await td.send("PATCH", "/api/strips/soft-evenings", { members: ["01ZZZZZZZZZZZZZZZZZZZZZZZZ"] })).status).toBe(404);
    const unpinned = await td.send("PATCH", "/api/strips/quiet-cards", { pinned: false });
    expect(unpinned.json().pinned).toBe(false);
  });
});

describe("shelf, sweep and patch", () => {
  test("the shelf is null until a developed frame has rested for two weeks, then stays put", async () => {
    const sb3 = sandbox();
    const t3 = await startTestDaemon(sb3);
    try {
      expect((await t3.get("/api/shelf")).json()).toBeNull();
      seedFrame(t3.paths, { title: "Recent one", daysAgo: 2 });
      expect((await t3.get("/api/shelf")).json()).toBeNull();
      const old = seedFrame(t3.paths, { title: "Old favourite", daysAgo: 40, fm: { mood: ["dusk", "warm"] } });
      t3.handle.d.syncIfStale(0);
      const first = (await t3.get("/api/shelf")).json();
      expect(first.uid).toBe(old.uid);
      expect((await t3.get("/api/shelf")).json().uid).toBe(old.uid);
      expect(first.urls).toBeDefined();
    } finally {
      await t3.stop();
      sb3.cleanup();
    }
  });

  test("the sweep offers at most ten, only on its weekday, and applies keep, let go and regroup", async () => {
    const sb4 = sandbox();
    const t4 = await startTestDaemon(sb4);
    try {
      const seeded = Array.from({ length: 12 }, (_, i) => seedFrame(t4.paths, { title: `Sweep candidate ${i}`, daysAgo: 10 + i }));
      t4.handle.d.syncIfStale(0);
      const today = new Date().getDay();
      writeFileSync(join(sb4.state, "config.json"), JSON.stringify({ sweep_weekday: (today + 1) % 7 }));
      expect((await t4.get("/api/sweep")).json<any>()).toEqual({ items: [] });
      writeFileSync(join(sb4.state, "config.json"), JSON.stringify({ sweep_weekday: today }));
      const offered = (await t4.get("/api/sweep")).json().items;
      expect(offered).toHaveLength(10);
      const [keepIt, letIt, groupIt] = offered;

      const k = await t4.send("POST", `/api/sweep/${keepIt.uid}`, { decision: "keep" });
      expect(k.status).toBe(200);
      expect(readFm(seeded.find((s) => s.uid === keepIt.uid)!.file).sweep).toMatchObject({ decision: "keep" });
      const l = await t4.send("POST", `/api/sweep/${letIt.uid}`, { decision: "let_go" });
      expect(l.json()).toMatchObject({ decision: "let_go", let_go: true, uid: letIt.uid });
      expect(existsSync(join(sb4.home, "let-go", letIt.id, `${letIt.id}.md`))).toBe(true);
      const g = await t4.send("POST", `/api/sweep/${groupIt.uid}`, { decision: "regroup", strip: "Quiet cards" });
      expect(g.json().strips).toEqual(["quiet-cards"]);
      expect(existsSync(join(sb4.home, "strips", "quiet-cards.md"))).toBe(true);

      const after = (await t4.get("/api/sweep")).json().items;
      expect(after).toHaveLength(7);
      expect(after.some((i: any) => [keepIt.uid, letIt.uid, groupIt.uid].includes(i.uid))).toBe(false);
      expect((await t4.send("POST", `/api/sweep/${keepIt.uid}`, { decision: "maybe" })).status).toBe(400);
      expect((await t4.send("POST", `/api/sweep/${keepIt.uid}`, { decision: "regroup" })).status).toBe(400);
      expect((await t4.send("POST", "/api/sweep/01ZZZZZZZZZZZZZZZZZZZZZZZZ", { decision: "keep" })).status).toBe(404);
    } finally {
      await t4.stop();
      sb4.cleanup();
    }
  });

  test("patch text comes from the frames, the owner's notes and the avoid tag", async () => {
    const sb5 = sandbox();
    const t5 = await startTestDaemon(sb5);
    try {
      seedFrame(t5.paths, { title: "Cosmos", fm: { palette: ["#ffffff", "#1c1c1c"], mood: ["clean", "muted"], note: "One bold grotesque wordmark, quiet white ground.", tags_owner: ["wordmark"], tags: ["wordmark"] } });
      seedFrame(t5.paths, { title: "Anchor Home", fm: { palette: ["#6a1bff", "#b04dff"], mood: ["vivid", "loud"], tags_owner: ["avoid"], tags: ["avoid"] } });
      t5.handle.d.syncIfStale(0);
      const r = await t5.get("/api/patch");
      expect(r.status).toBe(200);
      const p = r.json();
      expect(p.patch.avoid).toBe("Anchor Home");
      expect(p.patch.type).toContain("grotesque");
      expect(p.patch.palette).toContain("#ffffff");
      expect(p.text.startsWith("<!-- lightwell:patch:start")).toBe(true);
      expect(p.text).toContain("avoid: Anchor Home");
      expect((await t5.get("/api/patch?strip=nope")).status).toBe(404);
    } finally {
      await t5.stop();
      sb5.cleanup();
    }
  });
});

describe("reindex and doctor", () => {
  test("POST /api/reindex and GET /api/doctor return the CLI reports", async () => {
    const ri = await td.send("POST", "/api/reindex", {});
    expect(ri.status).toBe(200);
    expect(ri.json()).toMatchObject({ invalid: 0 });
    expect(ri.json().frames).toBeGreaterThan(5);
    const full = await td.send("POST", "/api/reindex", { full: true });
    expect(full.json().frames).toBe(ri.json().frames);
    const doc = (await td.get("/api/doctor")).json();
    expect(doc.paths.library).toBe(sb.home);
    expect(doc.daemon).toMatchObject({ running: true, port: td.port });
    expect(doc.library.invalid).toEqual([]);
    expect(doc.cache.consistent).toBe(true);
    expect(typeof doc.exit_code).toBe("number");
  });
});

describe("GET /assets and the web app", () => {
  test("serves files under assets/ and refuses anything that leaves it", async () => {
    const made = await keep({ kind: "file", path: fixture("night.png") });
    const ok = await td.get(`/assets/${made.id}/original.png`);
    expect(ok.status).toBe(200);
    expect(ok.headers["content-type"]).toBe("image/png");
    expect(ok.headers["content-security-policy"]).toContain("sandbox");
    expect(ok.headers["x-content-type-options"]).toBe("nosniff");
    const tag = String(ok.headers.etag);
    expect((await td.get(`/assets/${made.id}/original.png`, { "if-none-match": tag })).status).toBe(304);

    // un-normalised paths, sent exactly as written
    for (const path of ["/assets/../../etc/passwd", "/assets/%2e%2e/%2e%2e/etc/passwd", `/assets/${made.id}/..%2f..%2f..%2fetc%2fpasswd`, `/assets/${made.id}/../../../etc/passwd`, "/assets//etc/passwd", `/assets/${made.id}/%00`]) {
      const r = await td.get(path);
      expect([400, 404]).toContain(r.status);
      expect(r.text).not.toContain("root:");
    }
    expect((await td.get(`/assets/${made.id}/nope.png`)).status).toBe(404);
    expect((await td.get(`/assets/${made.id}`)).status).toBe(400);
    symlinkSync("/etc/hosts", join(sb.home, "assets", made.id, "escape.txt"));
    expect((await td.get(`/assets/${made.id}/escape.txt`)).status).toBe(400);
    expect((await raw(td.port, { path: `/assets/${made.id}/original.png` })).status).toBe(401);
  });

  test("honours Range so video can seek and autoplay", async () => {
    const made = await keep({ kind: "file", path: fixture("night.png") });
    const full = await td.get(`/assets/${made.id}/original.png`);
    const size = Number(full.headers["content-length"]);
    expect(full.headers["accept-ranges"]).toBe("bytes");

    const first4 = await td.get(`/assets/${made.id}/original.png`, { range: "bytes=0-3" });
    expect(first4.status).toBe(206);
    expect(first4.headers["content-range"]).toBe(`bytes 0-3/${size}`);
    expect(first4.headers["content-length"]).toBe("4");

    const openEnded = await td.get(`/assets/${made.id}/original.png`, { range: `bytes=${size - 2}-` });
    expect(openEnded.status).toBe(206);
    expect(openEnded.headers["content-range"]).toBe(`bytes ${size - 2}-${size - 1}/${size}`);

    const suffix = await td.get(`/assets/${made.id}/original.png`, { range: "bytes=-5" });
    expect(suffix.status).toBe(206);
    expect(suffix.headers["content-range"]).toBe(`bytes ${size - 5}-${size - 1}/${size}`);

    expect((await td.get(`/assets/${made.id}/original.png`, { range: `bytes=${size}-${size + 10}` })).status).toBe(416);
    expect((await td.get(`/assets/${made.id}/original.png`, { range: "bytes=not-a-range" })).status).toBe(200);
  });

  test("the app shell is served with a strict CSP, and nothing outside the app folder", async () => {
    const placeholder = await td.get("/");
    expect(placeholder.status).toBe(200);
    expect(placeholder.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(placeholder.headers["content-type"]).toContain("text/html");

    const appDir = mkdtempSync(join(tmpdir(), "lw-app-"));
    mkdirSync(join(appDir, "views"));
    writeFileSync(join(appDir, "index.html"), "<!doctype html><title>app</title>");
    writeFileSync(join(appDir, "app.js"), "export {}");
    writeFileSync(join(appDir, "views", "table.js"), "export {}");
    writeFileSync(join(sb.root, "secret.txt"), "secret");
    const sb6 = sandbox();
    const t6 = await startTestDaemon(sb6, { appDir });
    try {
      expect((await t6.get("/")).text).toContain("<title>app</title>");
      expect((await t6.get("/app/app.js")).status).toBe(200);
      expect((await t6.get("/app/app.js")).headers["content-type"]).toContain("javascript");
      expect((await t6.get("/app.js")).status).toBe(200);
      expect((await t6.get("/app/views/table.js")).status).toBe(200);
      for (const path of ["/app/../secret.txt", "/app/%2e%2e/secret.txt", "/../secret.txt", "/app/views/../../secret.txt"]) {
        const r = await t6.get(path);
        expect([400, 404]).toContain(r.status);
        expect(r.text).not.toContain("secret");
      }
      expect((await raw(t6.port, { path: "/" })).status).toBe(401);
    } finally {
      await t6.stop();
      sb6.cleanup();
      rmSync(appDir, { recursive: true, force: true });
    }
  });
});

describe("the API never leaks a total", () => {
  test("no list response has a total or count key", async () => {
    for (const path of ["/api/clips", "/api/strips", "/api/sheets", "/api/sweep"]) {
      const body = (await td.get(path)).json();
      for (const key of Object.keys(body)) expect(key).not.toMatch(/total|count/i);
    }
  });
});
