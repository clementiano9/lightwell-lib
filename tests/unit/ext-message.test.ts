// @dr DR-02, DR-08
import { describe, expect, test } from "bun:test";
// @ts-ignore the extension is plain JavaScript
import { TEXT_CAP, buildMessage, capText, eventMessage, isKeepable, kindForMenu, labelFor, noteMessage } from "../../extension/lib/message.js";

const tab = { url: "https://example.com/post?id=7", title: "A post about dusk" };
const KEYS = ["v", "kind", "url", "title", "text", "src", "page_url", "og_image", "shot_b64"];

describe("message builder", () => {
  test("page: the tab address and title, a shot, every key present", () => {
    const m = buildMessage("page", { tab, ogImage: "https://example.com/og.jpg", shotB64: "QUJD" });
    expect(Object.keys(m)).toEqual(KEYS);
    expect(m).toMatchObject({ v: 1, kind: "page", url: tab.url, title: tab.title, page_url: tab.url, og_image: "https://example.com/og.jpg", shot_b64: "QUJD", text: "", src: "" });
  });

  test("selection: the selected text, capped at 20,000 characters", () => {
    const m = buildMessage("selection", { tab, info: { pageUrl: tab.url, selectionText: "x".repeat(TEXT_CAP + 500) } });
    expect(m.kind).toBe("selection");
    expect(m.text.length).toBe(20000);
    expect(m.url).toBe(tab.url);
    expect(capText("short")).toBe("short");
    expect(capText(undefined)).toBe("");
  });

  test("image: the image address is the thing kept, the page is where it was seen", () => {
    const m = buildMessage("image", { tab, info: { pageUrl: tab.url, srcUrl: "https://cdn.example.com/dusk.jpg" } });
    expect(m).toMatchObject({ kind: "image", url: "https://cdn.example.com/dusk.jpg", src: "https://cdn.example.com/dusk.jpg", page_url: tab.url });
  });

  test("link: the link target", () => {
    const m = buildMessage("link", { tab, info: { pageUrl: tab.url, linkUrl: "https://example.org/essay" } });
    expect(m).toMatchObject({ kind: "link", url: "https://example.org/essay", src: "https://example.org/essay", page_url: tab.url });
  });

  test("video: a web address is kept as is, a blob: source falls back to the page", () => {
    expect(buildMessage("video", { tab, info: { pageUrl: tab.url, srcUrl: "https://v.example.com/a.mp4" } }).url).toBe("https://v.example.com/a.mp4");
    const blob = buildMessage("video", { tab, info: { pageUrl: tab.url, srcUrl: "blob:https://example.com/abc" } });
    expect(blob.url).toBe(tab.url);
    expect(blob.src).toBe("blob:https://example.com/abc");
  });

  test("missing pieces become empty strings, never undefined", () => {
    const m = buildMessage("page", {});
    for (const k of KEYS.filter((k) => k !== "shot_b64" && k !== "v")) expect(typeof m[k]).toBe("string");
    expect(m.shot_b64).toBeNull();
  });

  test("unknown kinds throw", () => {
    expect(() => buildMessage("audio", { tab })).toThrow();
  });

  test("the five context menu ids map to the five kinds", () => {
    expect(["keep-page", "keep-selection", "keep-image", "keep-link", "keep-video"].map(kindForMenu)).toEqual(["page", "selection", "image", "link", "video"]);
    expect(kindForMenu("something-else")).toBeNull();
  });
});

describe("helpers", () => {
  test("only web addresses and data images can be kept", () => {
    expect(isKeepable("https://a.example/")).toBe(true);
    expect(isKeepable("http://a.example/")).toBe(true);
    expect(isKeepable("data:image/png;base64,AAAA")).toBe(true);
    for (const u of ["chrome://extensions", "file:///etc/hosts", "about:blank", "", undefined, "blob:https://a/b"]) expect(isKeepable(u)).toBe(false);
  });

  test("labels: kept, already kept, and the failure wording", () => {
    expect(labelFor({ ok: true })).toBe("kept · fresh");
    expect(labelFor({ ok: true, duplicate: true, label: "already kept" })).toBe("already kept");
    expect(labelFor({ ok: false, label: "not kept" })).toBe("not kept");
    expect(labelFor(undefined)).toBe("not kept, retrying");
  });

  test("note and event messages are shaped for the host", () => {
    expect(noteMessage("U1", "a line")).toEqual({ v: 1, kind: "note", uid: "U1", text: "a line" });
    expect(eventMessage("mark", 12.6)).toEqual({ v: 1, kind: "event", name: "mark", ms: 13 });
    expect(eventMessage("mark", -5).ms).toBe(0);
  });
});
