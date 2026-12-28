// @dr DR-02, DR-08, DR-09, DR-23
// The Chrome extension against the real native host, in Chrome for Testing (branded Chrome ignores --load-extension).
// The extension is the shipped one except for one test copy that adds host access, because reading or drawing on a page
// needs a user gesture (toolbar click, shortcut, menu) that automation cannot make; see tests/ui/_ext-harness.mjs.
import assert from "node:assert/strict";
import { existsSync, renameSync } from "node:fs";
import { after, before, describe, test } from "./_node.mjs";
import { chromePath, fixtureServer, framesOf, installHost, launch, percentile, rawChrome, sandboxDirs, testExtension, waitFor } from "./_ext-harness.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HAVE_CHROME = chromePath() !== null;
const DEBUG_PORT = 9400 + Math.floor(Math.random() * 400);

async function browserCdp(port, method, params = {}) {
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  const reply = await new Promise((resolve) => {
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id === 1) resolve(msg);
    };
    ws.send(JSON.stringify({ id: 1, method, params }));
  });
  ws.close();
  return reply.result;
}

describe("extension with host access (test copy)", { skip: !HAVE_CHROME && "Chrome for Testing is not installed", timeout: 90000 }, () => {
  let d, srv, ctx, worker, extId, host, page, quotaAt = 0;

  // chrome.tabs.captureVisibleTab allows two calls a second; keeps closer than that lose their thumbnail.
  const quota = async () => {
    const wait = quotaAt + 650 - Date.now();
    if (wait > 0) await sleep(wait);
    quotaAt = Date.now();
  };
  const activeTabKeep = (w = worker) =>
    w.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return await self.keepPage(tab);
    });
  const open = async (n) => {
    await page.goto(srv.url(n));
    await page.bringToFront();
    return srv.url(n);
  };
  const mark = () => page.locator("lightwell-mark [role=status]");

  before(async () => {
    d = sandboxDirs();
    host = installHost(d);
    srv = await fixtureServer();
    const ext = testExtension(d, { hostAccess: true });
    ({ context: ctx, worker, extId } = await launch(d, ext, { extraArgs: [`--remote-debugging-port=${DEBUG_PORT}`] }));
    page = await ctx.newPage();
    // The first keep of a browser session pays for a cold worker, canvas and host start; it is measured and printed, and
    // the timed assertions below describe the keeps after it.
    await open(0);
    const cold = await activeTabKeep();
    quotaAt = Date.now();
    console.log(`# cold first keep: ${cold.invokeToReplyMs} ms invoke to reply (prepare ${cold.prepareMs}, host ${cold.sendMs})`);
  });
  after(async () => {
    await ctx?.close();
    await srv?.close();
    d?.cleanup();
  });

  test("the extension id is the one the host manifest allows", () => {
    assert.equal(extId, host.report.extension_id);
    assert.equal(extId, host.report.computed_from_key);
  });

  test("keepPage: a frame with the page URL inside 1,000 ms, captured_via extension, and the mark within 300 ms of the reply", async () => {
    const url = await open(1);
    await quota();
    const t0 = performance.now();
    const keep = activeTabKeep();
    const frame = await waitFor(() => framesOf(d).find((f) => f.url === url), { timeout: 1000 });
    assert.ok(frame.value, "no frame within 1,000 ms");
    assert.ok(performance.now() - t0 < 1000);
    assert.equal(frame.value.via, "extension");
    assert.equal(frame.value.type, "page");
    const r = await keep;
    assert.equal(r.ok, true);
    assert.equal(r.label, "kept · fresh");
    assert.ok(r.invokeToReplyMs < 1000, `invoke to reply ${r.invokeToReplyMs} ms`);
    assert.ok(r.markShown && r.markMs <= 300, `mark came ${r.markMs} ms after the reply`);
    await mark().waitFor({ state: "visible", timeout: 1000 });
    assert.equal((await mark().textContent()).includes("kept · fresh"), true);
    assert.equal(await mark().getAttribute("aria-live"), "polite");
  });

  test("the thumbnail is the tab picture, stored with the frame; the mark shows it in grey", async () => {
    const url = await open(2);
    await quota();
    const r = await activeTabKeep();
    assert.equal(r.ok, true);
    assert.ok(r.shotBytes > 0, "captureVisibleTab gave no picture");
    const f = (await waitFor(() => framesOf(d).find((x) => x.url === url), { timeout: 1000 })).value;
    assert.match(f.thumb ?? "", /^assets\/.+\/thumb\.jpg$/);
    const filter = await page.evaluate(() => getComputedStyle(document.querySelector("lightwell-mark").shadowRoot.querySelector("img")).filter);
    assert.match(filter, /grayscale\(1\)/);
  });

  test("the mark is quiet: it holds for about 6 s, long enough to add a line, then fades out and removes itself", async () => {
    await open(3);
    await quota();
    await activeTabKeep();
    await mark().waitFor({ state: "visible", timeout: 1000 });
    const t0 = performance.now();
    await page.locator("lightwell-mark").waitFor({ state: "detached", timeout: 9000 });
    const held = performance.now() - t0;
    assert.ok(held > 5500 && held < 7600, `held ${Math.round(held)} ms`);
  });

  test("context menu: selection, image, link and video are kept with what they point at and where they were seen", async () => {
    const url = await open(4);
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
    const keep = (info) =>
      worker.evaluate(async ([info, tabId]) => self.keepContext(info, await chrome.tabs.get(tabId)), [info, tabId]);
    const pageUrl = url;
    const results = [
      await keep({ menuItemId: "keep-selection", pageUrl, selectionText: "grain on the sky above the harbour" }),
      await keep({ menuItemId: "keep-image", pageUrl, srcUrl: `http://127.0.0.1:${srv.port}/dusk.png` }),
      await keep({ menuItemId: "keep-link", pageUrl, linkUrl: "https://example.org/essay" }),
      await keep({ menuItemId: "keep-video", pageUrl, srcUrl: "https://www.youtube.com/watch?v=abc123" }),
    ];
    assert.deepEqual(results.map((r) => r.ok), [true, true, true, true]);
    await sleep(150);
    const frames = framesOf(d);
    const sel = frames.find((f) => f.type === "text" && f.text.includes("grain on the sky above the harbour"));
    assert.ok(sel, "selection frame");
    assert.equal(sel.url, pageUrl);
    assert.ok(frames.find((f) => f.url === `http://127.0.0.1:${srv.port}/dusk.png`));
    assert.ok(frames.find((f) => f.url === "https://example.org/essay"));
    assert.equal(frames.find((f) => f.url === "https://www.youtube.com/watch?v=abc123")?.type, "video");
    assert.ok(frames.filter((f) => f.via === "extension").length >= 4);
    assert.equal(await page.locator("lightwell-mark").count(), 1, "only one mark at a time");
  });

  test("add a line: the sliver turns into a field and the note lands in the frame file", async () => {
    const url = await open(5);
    await quota();
    await activeTabKeep();
    await page.locator("lightwell-mark button", { hasText: "add a line" }).click();
    await page.locator("lightwell-mark input").fill("the grain on the sky");
    await page.locator("lightwell-mark input").press("Enter");
    const f = await waitFor(() => framesOf(d).find((x) => x.url === url && x.note), { timeout: 2000 });
    assert.ok(f.value, "the note never reached the file");
    assert.equal(f.value.note, "the grain on the sky");
  });

  test("reduced motion: the mark appears without a slide", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    try {
      await open(6);
      await quota();
      await activeTabKeep();
      const durations = await page.evaluate(() => document.querySelector("lightwell-mark").shadowRoot.querySelector("[role=status]").getAnimations().map((a) => a.effect.getTiming().duration));
      assert.ok(durations.includes(0), `animation durations ${durations}`);
    } finally {
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  test("a page the extension cannot keep flips the icon to failed and writes no frame", async () => {
    const before = framesOf(d).length;
    const r = await worker.evaluate(async () => {
      self.lightwell.icon = "base";
      const r = await self.keepPage({ id: -1, url: "chrome://version", title: "x" });
      return { r, icon: self.lightwell.icon };
    });
    assert.equal(r.r.error, "unsupported_url");
    assert.equal(r.icon, "failed");
    assert.equal(framesOf(d).length, before);
    await worker.evaluate(() => (self.lightwell.lastFailed = false));
  });

  test("worker stopped mid-session: woken from outside, it starts with empty globals and the keep lands", async () => {
    const url = await open(7);
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
    await worker.evaluate(() => (self.__generation = "old worker"));
    const { targetInfos } = await browserCdp(DEBUG_PORT, "Target.getTargets");
    const sw = targetInfos.find((t) => t.type === "service_worker" && t.url.includes(extId));
    assert.ok(sw, "no service worker target");
    await browserCdp(DEBUG_PORT, "Target.closeTarget", { targetId: sw.targetId });
    await sleep(500);
    // Wake it the way a menu click or shortcut would: an event from outside, here a message from an extension page.
    const ext = await ctx.newPage();
    await ext.goto(`chrome-extension://${extId}/manifest.json`);
    await quota();
    const t0 = performance.now();
    const r = await ext.evaluate((tabId) => chrome.runtime.sendMessage({ type: "lightwell:keep-page", tabId }), tabId);
    const f = await waitFor(() => framesOf(d).find((x) => x.url === url), { timeout: 2000 });
    const ms = performance.now() - t0;
    await ext.close();
    assert.ok(f.value, "no frame after the worker was stopped");
    assert.equal(r.ok, true);
    // Playwright keeps the old handle for a restarted worker; its globals show whether the script ran again from the top.
    assert.equal(await worker.evaluate(() => String(self.__generation)), "undefined", "the worker kept its old global state, so it was not restarted");
    console.log(`# worker closed through CDP and restarted by a message; the frame landed ${Math.round(ms)} ms after it`);
  });

  test("host unreachable: the failure mark stays, the save waits in the extension, and lands when the host is back", async () => {
    const url = await open(8);
    await quota();
    const off = `${host.file}.off`;
    renameSync(host.file, off);
    let r;
    try {
      r = await activeTabKeep();
    } finally {
      assert.ok(existsSync(off));
    }
    assert.equal(r.ok, false);
    assert.equal(r.error, "host_unreachable");
    assert.equal(r.label, "not kept, retrying");
    await mark().waitFor({ state: "visible", timeout: 1000 });
    assert.ok((await mark().textContent()).includes("not kept, retrying"));
    await sleep(2600);
    assert.equal(await page.locator("lightwell-mark").count(), 1, "the failure mark must stay");
    assert.equal(await worker.evaluate(() => self.lightwellPending()), 1);
    assert.equal(await worker.evaluate(() => self.lightwell.icon), "failed");
    assert.equal(framesOf(d).some((f) => f.url === url), false);

    renameSync(off, host.file);
    const delivered = await worker.evaluate(() => self.lightwellDrain());
    assert.equal(delivered, 1);
    assert.ok(framesOf(d).some((f) => f.url === url && f.via === "extension"));
    assert.equal(await worker.evaluate(() => self.lightwellPending()), 0);
    assert.equal(await worker.evaluate(() => self.lightwell.icon), "base");
    await page.locator("lightwell-mark").click();
    await page.locator("lightwell-mark").waitFor({ state: "detached", timeout: 2000 }).catch(() => {});
  });

  test("a page that refuses injection (a Chrome error page): the keep still lands, no mark is drawn, the icon says kept for about 2 s", async () => {
    const target = "http://127.0.0.1:1/refused";
    await page.goto(target).catch(() => {});
    await page.bringToFront();
    await quota();
    // goto settles before the browser has updated the tab's address, so the keep waits until the tab shows the refused page.
    const activeUrl = () => worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.url ?? "");
    const ready = (u) => u.startsWith(target) || u.startsWith("chrome-error:");
    let tabUrl = await activeUrl();
    for (let i = 0; i < 200 && !ready(tabUrl); i++) {
      await sleep(25);
      tabUrl = await activeUrl();
    }
    assert.ok(ready(tabUrl), `the tab never showed the refused page: ${tabUrl}`);
    const r = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const out = await self.keepPage(tab);
      return { out, icon: self.lightwell.icon, url: tab.url };
    });
    assert.equal(r.out.ok, true, JSON.stringify(r));
    assert.equal(r.out.markShown, false);
    assert.equal(r.icon, "kept");
    assert.ok(ready(r.url), `the kept tab was ${r.url}`);
    const landed = await waitFor(() => framesOf(d).find((f) => f.url === r.url && f.via === "extension"), { timeout: 2000 });
    assert.ok(landed.value, `${r.url} did not land: ${JSON.stringify(framesOf(d).map((f) => [f.url, f.via]))}`);
    await sleep(2400);
    assert.equal(await worker.evaluate(() => self.lightwell.icon), "base");
  });

  test("latency: 10 keeps, invoke to host reply and reply to mark", async () => {
    const reply = [];
    const marks = [];
    for (let i = 0; i < 10; i++) {
      await open(20 + i);
      await quota();
      const r = await activeTabKeep();
      assert.equal(r.ok, true);
      reply.push(r.invokeToReplyMs);
      marks.push(r.markMs ?? 9999);
    }
    const a = percentile(reply, 95);
    const b = percentile(marks, 95);
    console.log(`# ext_invoke_to_reply_p95_ms=${a} (p50 ${percentile(reply, 50)}) ext_mark_after_reply_p95_ms=${b}`);
    assert.ok(a < 1000);
    assert.ok(b <= 300);
  });
});

describe("shipped extension (no host access, no user gesture)", { skip: !HAVE_CHROME && "Chrome for Testing is not installed", timeout: 60000 }, () => {
  let d, srv, ctx, worker, host;
  before(async () => {
    d = sandboxDirs();
    host = installHost(d);
    srv = await fixtureServer();
    ({ context: ctx, worker } = await launch(d, testExtension(d, { hostAccess: false })));
  });
  after(async () => {
    await ctx?.close();
    await srv?.close();
    d?.cleanup();
  });

  test("without a gesture the extension cannot even read the tab address, so nothing is kept and the icon says so", async () => {
    const page = await ctx.newPage();
    await page.goto(srv.url(50));
    await page.bringToFront();
    const r = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const out = await self.keepPage(tab);
      return { out, icon: self.lightwell.icon, sawUrl: typeof tab.url === "string" };
    });
    assert.equal(r.sawUrl, false, "the shipped manifest must not expose tab urls without activeTab");
    assert.equal(r.out.ok, false);
    assert.equal(r.icon, "failed");
    assert.equal(framesOf(d).length, 0);
  });

  test("the host manifest allows exactly this extension and nothing else", () => {
    assert.equal(host.report.extension_id, new URL(worker.url()).host);
  });
});

// Chrome's own idle timer. No Playwright, so no debugger is attached to the worker and Chrome can stop it after about 30 s.
describe("service worker idle termination (Chrome stops it, a later keep still lands)", { skip: !HAVE_CHROME && "Chrome for Testing is not installed", timeout: 120000 }, () => {
  let d, srv, chrome, extId;
  before(async () => {
    d = sandboxDirs();
    extId = installHost(d).report.extension_id;
    srv = await fixtureServer();
    chrome = await rawChrome(d, testExtension(d, { hostAccess: true }), 9100 + Math.floor(Math.random() * 300), extId);
  });
  after(async () => {
    chrome?.kill();
    await sleep(300);
    await srv?.close();
    d?.cleanup();
  });

  test("after 35 s idle the worker is gone, and a keep woken by a message lands in under a second", async () => {
    const url = srv.url(60);
    // The extension page is opened first so that the fixture page is the active tab the keep acts on.
    const ext = await chrome.open(`chrome-extension://${extId}/manifest.json`);
    for (let i = 0; i < 50; i++) {
      const ready = await chrome.evaluate(ext, `location.protocol === "chrome-extension:" && typeof chrome.runtime?.sendMessage === "function"`).catch(() => false);
      if (ready) break;
      await sleep(100);
    }
    await chrome.open(url);
    await sleep(800);
    const keep = () => chrome.evaluate(ext, `chrome.runtime.sendMessage({ type: "lightwell:keep-page" })`);
    const first = await keep();
    assert.equal(first.ok, true);
    const t0 = performance.now();
    let gone = false;
    while (performance.now() - t0 < 50000 && !gone) {
      await sleep(1000);
      gone = (await chrome.worker()) === null;
    }
    const idleMs = Math.round(performance.now() - t0);
    assert.equal(gone, true, "Chrome did not stop the worker within 50 s");
    assert.ok(idleMs >= 25000, `the worker stopped after ${idleMs} ms`);
    await sleep(Math.max(0, 35000 - idleMs));
    const t1 = performance.now();
    const second = await keep();
    assert.equal(second.ok, true);
    const f = await waitFor(() => framesOf(d).filter((x) => x.url === url).length >= 1, { timeout: 1000 });
    assert.ok(f.value);
    assert.notEqual(await chrome.worker(), null, "the message did not start the worker again");
    console.log(`# Chrome stopped the idle worker after ${idleMs} ms; the next keep, which started a new worker, finished in ${Math.round(performance.now() - t1)} ms`);
  });
});
