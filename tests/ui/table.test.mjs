// @dr DR-19 DR-20 DR-21 DR-23 DR-24
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "./_node.mjs";
import { axeRun, go, launch, openApp, openDials, serious, shot, startApp } from "./_harness.mjs";

describe("table", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 120 });
    // the shelf frame gets a note so its note and source line can be checked
    const shelf = (await app.api("GET", "/api/shelf")).json;
    if (shelf) await app.api("PATCH", `/api/clips/${shelf.uid}`, { note: "the way the hero bleeds off the edge", context: "from the evening walk" });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  test("no counts, no badges, nothing unread", async () => {
    const { page, context } = await openApp(browser, app);
    const text = await page.locator("[data-view=table]").innerText();
    assert.doesNotMatch(text, /\b\d+\s*(new|unread|items?|frames?|left)\b/i);
    const badges = await page.evaluate(() => [...document.querySelectorAll("[class],[role]")].filter((e) => /badge/i.test(`${e.getAttribute("class") ?? ""} ${e.getAttribute("role") ?? ""}`)).length);
    assert.equal(badges, 0);
    const uppercase = await page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => getComputedStyle(e).textTransform === "uppercase").length);
    assert.equal(uppercase, 0);
    await shot(page, "table");
    await context.close();
  });

  test("the structure is fixed: lead, fresh, pinned rows, and the drawer in the top bar", async () => {
    const { page, context } = await openApp(browser, app);
    const order = await page.evaluate(() => [...document.querySelectorAll("[data-view=table] section")].map((e) => e.dataset.shelf !== undefined ? "shelf" : e.dataset.ledge));
    assert.equal(order[0], "shelf");
    assert.equal(order[1], "fresh");
    assert.equal(order.length, 5, "and nothing else");
    assert.equal(await page.locator('.places a[data-place="deep"]').getAttribute("href"), "#/deep");
    assert.equal(order.filter((x) => x === "pinned").length, 3);
    await context.close();
  });

  test("the shelf shows the owner's note and the moment it was kept, set once, and its name to a screen reader", async () => {
    const { page, context } = await openApp(browser, app);
    const shelf = page.locator("[data-shelf]");
    await shelf.waitFor();
    assert.equal(await shelf.locator("#lead-h").textContent(), "from the shelf");
    assert.match(await shelf.locator("[data-note]").innerText(), /hero bleeds/);
    assert.equal((await shelf.innerText()).replace("from the shelf", "").trim().replace(/\n+/g, "\n"), "the way the hero bleeds off the edge\nfrom the evening walk", "the note, then where it came from");
    assert.equal(await shelf.locator("#lead-h").evaluate((e) => e.classList.contains("vh")), true);
    assert.equal(await shelf.locator("button.frame").count(), 1);
    await context.close();
  });

  test("a latent frame is matte grey, desaturated, and carries no state word", async () => {
    const { page, context } = await openApp(browser, app);
    const latent = page.locator("[data-frame][data-state=latent]").first();
    await latent.waitFor();
    const filter = await latent.evaluate((e) => getComputedStyle(e).filter);
    assert.match(filter, /grayscale\(1\)/);
    const words = await latent.innerText();
    assert.doesNotMatch(words, /latent|developing|processing|pending|loading|new/i);
    assert.equal(await latent.locator("img").count(), 0);
    const name = await latent.getAttribute("aria-label");
    assert.match(name, /developing/);
    await context.close();
  });

  test("pinned rows keep the same order over three reloads", async () => {
    const { page, context } = await openApp(browser, app);
    const seen = [];
    for (let i = 0; i < 3; i++) {
      seen.push(await page.evaluate(() => [...document.querySelectorAll("[data-ledge=pinned]")].map((e) => e.dataset.strip).join(",")));
      await page.reload();
      await page.waitForSelector("html[data-ready]");
    }
    assert.equal(new Set(seen).size, 1, seen.join(" | "));
    assert.equal(seen[0].split(",").length, 3);
    await context.close();
  });

  test("the colour slider dims warm frames in place within 150 ms and removes none", async () => {
    const { page, context } = await openApp(browser, app);
    const all = (await app.api("GET", "/api/clips?limit=100")).json.items;
    const warm = new Set(all.filter((f) => f.light && f.light.temperature >= 0.6).map((f) => f.uid));
    const before = await page.locator("[data-view=table] button.frame").count();
    const rects = await page.evaluate(() => [...document.querySelectorAll("[data-view=table] button.frame")].map((b) => Math.round(b.getBoundingClientRect().left)));
    await openDials(page);
    await page.locator("[data-dial=temperature]").fill("1");
    await page.waitForTimeout(150);
    const dimmed = await page.evaluate((warmUids) => [...document.querySelectorAll("[data-view=table] button.frame")].filter((b) => warmUids.includes(b.dataset.frame)).map((b) => Number(getComputedStyle(b).opacity)), [...warm]);
    assert.ok(dimmed.length > 0, "the Table shows some warm frames");
    assert.ok(dimmed.every((o) => o <= 0.3), `opacities ${dimmed}`);
    assert.equal(await page.locator("[data-view=table] button.frame").count(), before);
    const after = await page.evaluate(() => [...document.querySelectorAll("[data-view=table] button.frame")].map((b) => Math.round(b.getBoundingClientRect().left)));
    assert.deepEqual(after, rects, "nothing moves");
    const label = await page.locator("[data-view=table] button.frame").nth(0).getAttribute("aria-label");
    assert.ok(label);
    await shot(page, "table-dials-cool");
    await page.locator("[data-dial=temperature]").fill("0.5");
    await page.waitForTimeout(160);
    const restored = await page.evaluate(() => [...document.querySelectorAll("[data-view=table] button.frame")].every((b) => Number(getComputedStyle(b).opacity) > 0.9));
    assert.ok(restored);
    await context.close();
  });

  test("the light slider moves by keyboard and says what it is set to", async () => {
    const { page, context } = await openApp(browser, app);
    await openDials(page);
    const dial = page.locator("[data-dial=brightness]");
    await dial.focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await dial.getAttribute("aria-valuetext"), "a little dark");
    assert.equal(await dial.inputValue(), "0.3");
    await page.keyboard.press("Backspace");
    assert.equal(await dial.getAttribute("aria-valuetext"), "any light");
    assert.equal(await dial.inputValue(), "0.5");
    await context.close();
  });

  test("fresh holds what was just kept and at most 24 frames", async () => {
    const { page, context } = await openApp(browser, app);
    const fresh = page.locator("[data-ledge=fresh] button.frame");
    const n = await fresh.count();
    assert.ok(n >= 2 && n <= 24, `fresh has ${n}`);
    const states = await fresh.evaluateAll((els) => els.map((e) => e.dataset.state));
    assert.ok(states.includes("latent"));
    await context.close();
  });

  test("a keep made while the window is visible slides in at the left of fresh within 4 s, once", async () => {
    const { page, context } = await openApp(browser, app);
    const count = (u) => page.evaluate((x) => document.querySelectorAll(`[data-view=table] [data-frame="${x}"]`).length, u);
    const kept = await app.api("POST", "/api/clips", { kind: "text", text: "a line I just liked", title: "a line I just liked" });
    assert.equal(kept.status, 202);
    await page.waitForFunction((u) => document.querySelector("[data-ledge=fresh] button.frame")?.dataset.frame === u, kept.json.uid, { timeout: 4000 });
    await page.waitForTimeout(3600);
    assert.equal(await count(kept.json.uid), 1, "one tile after another poll");
    const text = await page.locator("[data-view=table]").innerText();
    assert.doesNotMatch(text, /\b\d+\s*(new|unread|items?|frames?|left)\b/i);
    await context.close();
  });

  test("the group fixer note shows on hover and on focus; unpin is a named button there, and regroup is in the group", async () => {
    const { page, context } = await openApp(browser, app);
    const ledge = page.locator("[data-ledge=pinned]").first();
    const fixer = ledge.locator("[data-fixer]");
    assert.equal(Number(await fixer.evaluate((e) => getComputedStyle(e).opacity)), 0);
    assert.equal(await ledge.locator("button[data-act=unpin]").evaluate((e) => Number(getComputedStyle(e).opacity)), 1, "the pin shows without hover");
    await ledge.locator(".ledge-name").hover();
    await page.waitForTimeout(600);
    assert.equal(Number(await fixer.evaluate((e) => getComputedStyle(e).opacity)), 1);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(500);
    assert.equal(Number(await fixer.evaluate((e) => getComputedStyle(e).opacity)), 0);
    await ledge.locator(".ledge-link").focus();
    await page.waitForTimeout(250);
    assert.equal(Number(await fixer.evaluate((e) => getComputedStyle(e).opacity)), 1);
    const title = (await ledge.locator(".ledge-link").innerText()).trim();
    assert.equal(await ledge.locator("button[data-act=unpin]").getAttribute("aria-label"), `Unpin ${title}`);
    await ledge.locator(".ledge-link").click();
    await page.locator("[data-view=group] [data-act=rename]").click();
    assert.equal(await page.locator("[data-view=group] input.rename").inputValue(), title);
    assert.equal(await page.locator("[data-view=group] .take-out").first().isVisible(), false);
    await page.keyboard.press("Escape");
    await page.locator("[data-view=group] [data-act=take-out]").click();
    assert.ok(await page.locator("[data-view=group] .take-out").first().isVisible());
    await context.close();
  });

  test("put back keeps the slot and says so, and it stays put back after a reload", async () => {
    const { page, context } = await openApp(browser, app);
    const before = await page.locator("[data-shelf]").boundingBox();
    assert.equal(await page.locator("[data-act=putback]").evaluate((e) => Number(getComputedStyle(e).opacity)), 1, "put back shows without hover");
    await page.locator("[data-act=putback]").click();
    await page.waitForSelector("[data-shelf] .lead-slot");
    assert.match(await page.locator("[data-shelf]").innerText(), /Another one next time\./);
    await page.reload();
    await page.waitForSelector("html[data-ready]");
    assert.match(await page.locator("[data-shelf]").innerText(), /Another one next time\./);
    const after = await page.locator("[data-shelf]").boundingBox();
    assert.ok(Math.abs(after.width - before.width) <= before.width * 0.06, `the slot is kept: ${before.width} then ${after.width}`);
    await context.close();
  });

  test("an arrow key moves along a row and Enter opens the loupe", async () => {
    const { page, context } = await openApp(browser, app);
    const row = page.locator("[data-ledge=pinned]").first().locator("button.frame");
    await row.first().focus();
    const first = await row.first().getAttribute("data-frame");
    await page.keyboard.press("ArrowRight");
    const focused = await page.evaluate(() => document.activeElement.dataset.frame);
    assert.notEqual(focused, first);
    await page.keyboard.press("Enter");
    await page.waitForSelector("[data-view=loupe]");
    assert.equal(await page.evaluate(() => location.hash), `#/loupe/${focused}`);
    await context.close();
  });

  test("typing anywhere on the table lands in the search and opens deep", async () => {
    const { page, context } = await openApp(browser, app);
    await page.locator("#main").focus();
    await page.keyboard.press("w");
    await page.keyboard.type("arm");
    await page.waitForSelector("[data-view=deep]");
    assert.equal(await page.locator("#q").inputValue(), "warm");
    assert.equal(await page.locator("[data-view=table]").count(), 1);
    await context.close();
  });

  test("coming back to the window adds new keeps at the left of fresh and moves nothing else", async () => {
    const { page, context } = await openApp(browser, app);
    const lefts = () => page.evaluate(() => [...document.querySelectorAll("[data-view=table] button.frame")].map((b) => `${b.dataset.frame}:${b.dataset.row}`));
    const lead = () => page.locator("[data-shelf] li").boundingBox();
    const leadBefore = await lead();
    const rows = () => page.evaluate(() => [...document.querySelectorAll("[data-view=table] section")].map((s) => s.dataset.ledge ?? "shelf"));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const before = await lefts();
    const places = () => page.evaluate(() => [...document.querySelectorAll("[data-view=table] button.frame:not([data-row=fresh])")].map((b) => {
      const r = b.getBoundingClientRect();
      return [b.dataset.frame, r.x, r.y, r.width, r.height];
    }));
    const placesBefore = await places();
    const kept = await app.api("POST", "/api/clips", { kind: "text", text: "a second line I liked", title: "a second line I liked" });
    await page.evaluate(() => {
      const set = (v) => Object.defineProperty(document, "visibilityState", { get: () => v, configurable: true });
      set("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      set("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction((u) => document.querySelector("[data-ledge=fresh] button.frame")?.dataset.frame === u, kept.json.uid);
    const after = await lefts();
    assert.equal(after.length, before.length + 1);
    assert.deepEqual(after.filter((x) => !x.startsWith(kept.json.uid)), before);
    const leadAfter = await lead();
    assert.deepEqual(leadAfter, leadBefore);
    assert.deepEqual(await places(), placesBefore, "every print outside fresh is where it was");
    assert.ok((await rows()).includes("fresh"));
    await context.close();
  });

  test("a frame seen for two seconds leaves fresh at the next visit; one never seen stays", async () => {
    const { page, context } = await openApp(browser, app);
    const freshUids = await page.locator("[data-ledge=fresh] button.frame").evaluateAll((els) => els.map((e) => e.dataset.frame));
    assert.ok(freshUids.length >= 2);
    await page.bringToFront();
    await page.waitForTimeout(2600);
    const seen = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("lw-seen") ?? "{}")));
    assert.ok(seen.length >= 1, "something was seen");
    await page.goto(`${app.base}/`);
    await page.waitForSelector("html[data-ready]");
    const now = await page.locator("[data-ledge=fresh] button.frame").evaluateAll((els) => els.map((e) => e.dataset.frame));
    for (const u of seen) assert.ok(!now.includes(u), "a seen frame is gone from fresh");
    await context.close();
  });

  test("dropping a file on the window keeps it and puts it at the left of fresh at once", async () => {
    const { page, context } = await openApp(browser, app);
    const before = await page.locator("[data-ledge=fresh] button.frame").count();
    await page.evaluate(async () => {
      const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], "dropped-pixel.png", { type: "image/png" }));
      document.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
      document.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction((n) => document.querySelectorAll("[data-ledge=fresh] button.frame").length === n + 1, before);
    assert.equal(await page.locator("[data-ledge=fresh] button.frame").first().getAttribute("data-state"), "latent");
    const mark = page.locator("#mark");
    assert.match(await mark.innerText(), /kept · fresh/);
    const box = await mark.boundingBox();
    const view = page.viewportSize();
    assert.ok(view.width - (box.x + box.width) <= 32 && view.height - (box.y + box.height) <= 32, `bottom-right: ${JSON.stringify(box)}`);
    assert.equal(Math.round(box.width), 288);
    assert.equal(Math.round(box.height), 52);
    assert.ok(box.x > view.width / 2, "right side");
    const thumb = await mark.locator(".mark-thumb").boundingBox();
    assert.equal(Math.round(thumb.width), 36);
    assert.equal(Math.round(thumb.height), 36);
    assert.equal(await page.locator("#quiet").isHidden(), true, "the quiet line is not used for the mark");
    await page.waitForTimeout(900);
    assert.equal(await mark.isVisible(), true, "still held after a second");
    await mark.waitFor({ state: "hidden", timeout: 2000 });
    await context.close();
  });

  const DROP = `
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const bytes = new Uint8Array([...png, ...crypto.getRandomValues(new Uint8Array(8))]);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "dropped-once.png", { type: "image/png" }));
    document.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
    document.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  `;
  const FLIP = `
    const set = (v) => Object.defineProperty(document, "visibilityState", { get: () => v, configurable: true });
    set("hidden"); document.dispatchEvent(new Event("visibilitychange"));
    set("visible"); document.dispatchEvent(new Event("visibilitychange"));
  `;
  const run = (page, src) => page.evaluate(`(async () => { ${src} })()`);
  const freshCount = (page) => page.locator("[data-ledge=fresh] button.frame").count();
  const copies = (page, uid) => page.evaluate((u) => document.querySelectorAll(`[data-view=table] [data-frame="${u}"]`).length, uid);

  test("a dropped frame stays single after coming back to the window", async () => {
    const { page, context } = await openApp(browser, app);
    const before = await freshCount(page);
    await run(page, DROP);
    await page.waitForFunction((n) => document.querySelectorAll("[data-ledge=fresh] button.frame").length === n + 1, before);
    const uid = await page.locator("[data-ledge=fresh] button.frame").first().getAttribute("data-frame");
    assert.equal(await copies(page, uid), 1);
    await run(page, FLIP);
    await page.waitForTimeout(1000);
    assert.equal(await copies(page, uid), 1);
    assert.equal(await freshCount(page), before + 1);
    await context.close();
  });

  test("a keep from elsewhere appears when the window gains focus", async () => {
    const { page, context } = await openApp(browser, app);
    const kept = await app.api("POST", "/api/clips", { kind: "text", text: "kept from the hotkey", title: "kept from the hotkey" });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction((u) => document.querySelector("[data-ledge=fresh] button.frame")?.dataset.frame === u, kept.json.uid, { timeout: 2000 });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(800);
    assert.equal(await copies(page, kept.json.uid), 1);
    await context.close();
  });

  test("a drop racing a front return still leaves one tile", async () => {
    const { page, context } = await openApp(browser, app);
    const before = await freshCount(page);
    await run(page, DROP + FLIP);
    await page.waitForFunction((n) => document.querySelectorAll("[data-ledge=fresh] button.frame").length >= n + 1, before);
    await page.waitForTimeout(1500);
    const uid = await page.locator("[data-ledge=fresh] button.frame").first().getAttribute("data-frame");
    assert.equal(await copies(page, uid), 1);
    assert.equal(await freshCount(page), before + 1);
    await context.close();
  });

  test("a focus that lands during a return in flight still gets its own return", async () => {
    const { page, context } = await openApp(browser, app);
    await context.addInitScript(() => {
      const si = window.setInterval;
      window.setInterval = (f, t, ...a) => (t === 3000 ? 0 : si(f, t, ...a));
    });
    await page.reload();
    await page.waitForSelector("html[data-ready]");
    let firstSeen = false;
    await page.route(/\/api\/clips\?limit=24$/, async (route) => {
      const res = await route.fetch();
      if (!firstSeen) {
        firstSeen = true;
        await new Promise((r) => setTimeout(r, 1200));
      }
      await route.fulfill({ response: res });
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(200);
    const kept = await app.api("POST", "/api/clips", { kind: "text", text: "kept during a return", title: "kept during a return" });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction((u) => document.querySelector("[data-ledge=fresh] button.frame")?.dataset.frame === u, kept.json.uid, { timeout: 2500 });
    assert.equal(await copies(page, kept.json.uid), 1);
    await context.close();
  });

  test("after a 401 the poll stops and does not redraw the no-key screen", async () => {
    const { page, context } = await openApp(browser, app);
    let hits = 0;
    await page.route(/\/api\/clips\?limit=24$/, (route) => {
      hits++;
      return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "unauthorized", message: "no key" }) });
    });
    await page.waitForSelector("[data-view=unauthorized]", { timeout: 5000 });
    const seen = hits;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(7000);
    assert.equal(hits, seen, "no more requests after the 401");
    await context.close();
  });

  test("dropping an empty file says so in plain words and sends nothing", async () => {
    const { page, context } = await openApp(browser, app);
    const posts = [];
    page.on("request", (r) => r.method() === "POST" && posts.push(r.url()));
    await run(page, `
      const dt = new DataTransfer();
      dt.items.add(new File([], "empty.png", { type: "image/png" }));
      document.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
      document.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    `);
    await page.waitForFunction(() => /empty/i.test(document.getElementById("quiet")?.textContent ?? ""));
    const said = await page.locator("#quiet").innerText();
    assert.doesNotMatch(said, /data_b64|[\u2013\u2014]/);
    assert.deepEqual(posts, []);
    await context.close();
  });

  test("a link made by `taste open <uid>` opens that frame", async () => {
    const uid = (await app.api("GET", "/api/clips?limit=1")).json.items[0].uid;
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${app.authUrl}#/f/${uid}`);
    await page.waitForSelector("#loupe [data-view=loupe]");
    assert.equal(await page.evaluate(() => location.hash), `#/f/${uid}`);
    await context.close();
  });

  test("the empty library invites, with no search and no sliders", async () => {
    const empty = await startApp({ empty: true });
    try {
      const { page, context } = await openApp(browser, empty);
      // first run lands on setup once; the table is one step away
      await go(page, "#/table");
      await page.waitForSelector("[data-view=table] [data-empty]", { state: "attached" });
      const text = await page.locator("[data-view=table]").innerText();
      assert.match(text, /Nothing on the glass yet\./);
      assert.match(text, /⌃⌘K keeps part of the screen\. Or drop a file here\./);
      assert.equal(await page.locator("[data-empty] [data-act=bring-in]").getAttribute("href"), "#/setup/bring-in");
      assert.equal(await page.locator("#search").isVisible(), false);
      assert.equal(await page.locator("#dials").isVisible(), false);
      assert.equal(await page.locator("#light-btn").isVisible(), false);
      assert.equal(await page.locator("#clips-btn").isVisible(), false);
      assert.equal(await page.locator("[data-ledge]").count(), 0);
      await shot(page, "table-empty");
      await context.close();
    } finally {
      await empty.stop();
    }
  });
});

describe("table before anything is pinned", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 80 });
    for (const s of (await app.api("GET", "/api/strips")).json.items.filter((x) => x.pinned)) await app.api("PATCH", `/api/strips/${s.slug}`, { pinned: false });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  const sections = (page) => page.evaluate(() => [...document.querySelectorAll("[data-view=table] section")].map((e) => (e.dataset.shelf !== undefined ? "shelf" : e.dataset.ledge)));

  test("the two largest groups lie on the table with their pin in view", async () => {
    const strips = (await app.api("GET", "/api/strips")).json.items;
    const sized = [];
    for (const s of strips) sized.push([s.slug, (await app.api("GET", `/api/clips?strip=${s.slug}&limit=100`)).json.items.length]);
    sized.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    assert.ok(sized.length >= 3, "the demo library has three groups once they are unpinned");
    const { page, context } = await openApp(browser, app);
    assert.deepEqual(await sections(page), ["shelf", "fresh", "offered", "offered"]);
    assert.deepEqual(await page.locator("[data-ledge=offered]").evaluateAll((els) => els.map((e) => e.dataset.strip)), sized.slice(0, 2).map((x) => x[0]));
    for (const ledge of await page.locator("[data-ledge=offered]").all()) {
      const link = ledge.locator("button[data-act=pin]");
      assert.match(await link.getAttribute("aria-label"), /^Pin .+ to the table$/);
      assert.equal(await link.getAttribute("aria-pressed"), "false");
      assert.equal(await link.evaluate((e) => Number(getComputedStyle(e).opacity)), 1, "shown without hover");
      await link.focus();
      assert.ok((await ledge.locator("button.frame").count()) >= 1);
    }
    await page.locator("[data-ledge=offered] button[data-act=pin]").first().hover();
    await page.waitForSelector("#tip:not([hidden])");
    assert.equal(await page.locator("#tip").innerText(), "Pin to the table");
    assert.equal(await page.locator("[data-ledge=pinned]").count(), 0);
    await shot(page, "table-unpinned");
    await context.close();
  });

  test("the offer is composed once per visit: it does not move while the window is open", async () => {
    const { page, context } = await openApp(browser, app);
    const before = await sections(page);
    const strips = await page.locator("[data-ledge=offered]").evaluateAll((els) => els.map((e) => e.dataset.strip));
    await app.api("POST", "/api/clips", { kind: "text", text: "another line", title: "another line" });
    await page.waitForTimeout(800);
    assert.deepEqual(await sections(page), before);
    assert.deepEqual(await page.locator("[data-ledge=offered]").evaluateAll((els) => els.map((e) => e.dataset.strip)), strips);
    await context.close();
  });

  test("pinning from the table makes it a pinned row, ends the offer, and sticks across a reload", async () => {
    const { page, context } = await openApp(browser, app);
    const first = await page.locator("[data-ledge=offered]").first().getAttribute("data-strip");
    await page.locator(`[data-ledge=offered][data-strip="${first}"] [data-act=pin]`).click();
    await page.waitForFunction(() => document.querySelectorAll("[data-ledge=pinned]").length === 1);
    assert.equal(await page.locator("[data-ledge=offered]").count(), 0);
    assert.equal(await page.locator("[data-ledge=pinned]").first().getAttribute("data-strip"), first);
    assert.equal((await app.api("GET", `/api/strips/${first}`)).json.pinned, true);
    await page.reload();
    await page.waitForSelector("html[data-ready]");
    assert.deepEqual(await sections(page), ["shelf", "fresh", "pinned"]);
    await context.close();
  });

  test("with a group pinned, no group is offered", async () => {
    const { page, context } = await openApp(browser, app);
    assert.equal(await page.locator("[data-ledge=offered]").count(), 0);
    await context.close();
  });

  test("unpinning the last pinned row leaves the lead and fresh, says where the group is, and moves focus to deep", async () => {
    const { page, context } = await openApp(browser, app);
    await page.locator("[data-ledge=pinned] [data-act=unpin]").first().focus();
    await page.locator("[data-ledge=pinned] [data-act=unpin]").first().click();
    await page.waitForFunction(() => !document.querySelector("[data-ledge=pinned]"));
    assert.deepEqual(await sections(page), ["shelf", "fresh"]);
    assert.match(await page.locator("#quiet").innerText(), /^Unpinned\. .+ is in Deep\.$/);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.place), "deep");
    await context.close();
  });

  for (const scheme of ["light", "dark"]) {
    test(`axe finds nothing serious on the offered table in ${scheme}`, async () => {
      const { page, context } = await openApp(browser, app, { colorScheme: scheme });
      assert.equal(await page.locator("[data-ledge=offered]").count(), 2);
      await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(serious(await axeRun(page)), []);
      await context.close();
    });
  }
});

describe("a frame that could not be developed", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({
      frames: 30,
      extra: ({ home, cli }) => {
        const dir = join(home, "frames");
        for (const name of readdirSync(dir)) {
          if (!/rose-flat/.test(name) || !name.endsWith(".md")) continue;
          writeFileSync(join(dir, name), readFileSync(join(dir, name), "utf8").replace(/^state: .*$/m, "state: failed"));
        }
        cli("reindex");
      },
    });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    test(`it carries the words couldn't develop, inside the veil, at ${viewport.width} px`, async () => {
      const { page, context } = await openApp(browser, app, { viewport });
      const frame = page.locator("[data-ledge=fresh] button.frame[data-state=failed]").first();
      await frame.waitFor();
      const words = frame.locator(".dom.fail");
      assert.equal((await words.textContent()).trim(), "couldn't develop");
      assert.equal(await words.getAttribute("aria-hidden"), "true");
      assert.match(await frame.getAttribute("aria-label"), /could not be developed/);
      assert.notEqual(await words.evaluate((e) => getComputedStyle(e).display), "none");
      const f = await frame.boundingBox();
      const w = await words.boundingBox();
      assert.ok(w.x >= f.x - 1 && w.y >= f.y - 1 && w.x + w.width <= f.x + f.width + 1 && w.y + w.height <= f.y + f.height + 1, `words ${JSON.stringify(w)} inside frame ${JSON.stringify(f)}`);
      await shot(page, `table-failed-${viewport.width}`);
      await context.close();
    });
  }

  for (const scheme of ["light", "dark"]) {
    test(`axe finds nothing serious beside a failed frame in ${scheme}`, async () => {
      const { page, context } = await openApp(browser, app, { colorScheme: scheme });
      await page.locator("button.frame[data-state=failed]").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(serious(await axeRun(page)), []);
      await context.close();
    });
  }
});

describe("table, empty library", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({ empty: true });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  test("the first keep from elsewhere replaces the empty table on focus", async () => {
    const { page, context } = await openApp(browser, app);
    await page.waitForSelector("[data-view=table] [data-empty]", { state: "attached" });
    const kept = await app.api("POST", "/api/clips", { kind: "text", text: "my very first keep", title: "my very first keep" });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForSelector(`[data-view=table] [data-frame="${kept.json.uid}"]`, { state: "attached", timeout: 4000 });
    assert.equal(await page.locator("[data-view=table] [data-empty]").count(), 0);
    await context.close();
  });
});
