// @dr DR-13 DR-17 DR-19 DR-21 DR-24
// The fixes Clement approved on 2026-12-27, seen in the browser.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "./_node.mjs";
import { axeRun, launch, openApp, serious, startApp } from "./_harness.mjs";

const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 40))) if (await fn()) return true;
  return false;
};

describe("approved fixes", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 80 });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });
  const pinned = async () => (await app.api("GET", "/api/strips")).json.items.filter((s) => s.pinned).sort((a, b) => a.order - b.order);
  const say = (n) => app.api("POST", "/api/clips", { kind: "text", text: `line ${n}`, title: `line ${n}` });

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    test(`six keeps in a row move no group and leave the first one on the screen, at ${width} px`, async () => {
      const { page, context } = await openApp(browser, app, { viewport: { width, height } });
      const tops = () => page.locator("[data-ledge=pinned]").evaluateAll((l) => l.map((e) => e.getBoundingClientRect().top));
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const start = await tops();
      assert.ok(start[0] < height, `the first group starts at ${start[0]}`);
      for (let i = 0; i < 6; i++) {
        const { json } = await say(`${width}-${i}`);
        await page.waitForFunction((u) => document.querySelector("[data-ledge=fresh] button.frame")?.dataset.frame === u, json.uid, { timeout: 6000 });
        assert.deepEqual(await tops(), start);
      }
      const fresh = page.locator("[data-ledge=fresh] ul.wall");
      assert.ok(await fresh.evaluate((u) => u.scrollWidth > u.clientWidth), "the rest of fresh is reached sideways");
      assert.equal(await page.evaluate(() => document.querySelector("#base").scrollWidth <= document.querySelector("#base").clientWidth), true, "and the page does not move sideways");
      await context.close();
    });
  }

  test("the pencil on the table renames in place: Esc keeps the name, Enter saves it, and nothing moves", async () => {
    const { page, context } = await openApp(browser, app);
    const { slug, title } = (await pinned())[0];
    const sec = page.locator(`[data-ledge=pinned][data-strip="${slug}"]`);
    const pencil = sec.locator("[data-act=rename]");
    const link = sec.locator(".ledge-link");
    const wall = () => sec.locator("ul.wall").boundingBox();
    const at = await wall();
    assert.equal(await pencil.evaluate((e) => Number(getComputedStyle(e).opacity)), 1, "in view without hover");
    await pencil.click();
    assert.equal(await sec.locator("input.rename").inputValue(), title);
    assert.deepEqual(await wall(), at);
    await page.keyboard.type("not this");
    await page.keyboard.press("Escape");
    assert.equal(await link.innerText(), title);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.act), "rename");
    await page.keyboard.press("Enter");
    await sec.locator("input.rename").fill("evening grain");
    await page.keyboard.press("Enter");
    await link.waitFor();
    assert.equal(await link.innerText(), "evening grain");
    assert.equal(await pencil.getAttribute("aria-label"), "Rename evening grain");
    assert.deepEqual(await wall(), at);
    assert.match(readFileSync(join(app.home, "strips", `${slug}.md`), "utf8"), /^title: "evening grain"$/m);
    assert.deepEqual(serious(await axeRun(page)), []);
    await context.close();
  });

  test("a stop on one picture holds against a group that always sends, and the group says how many go first", async () => {
    await app.api("PATCH", "/api/config/cloud", { enabled: true, auto: false });
    const { slug } = (await pinned())[1];
    const { page, context } = await openApp(browser, app, { hash: `#/group/${slug}` });
    try {
      await page.locator("[data-view=group] details.about summary").click();
      const count = page.locator("[data-send-count]");
      await count.waitFor();
      const n = Number(/^Always sends (\d+) pictures? now, and new ones as they come\.$/.exec(await count.innerText())?.[1]);
      const members = (await app.api("GET", `/api/clips?strip=${slug}&limit=100`)).json.items;
      assert.ok(n > 1 && n <= members.length, `${n} of ${members.length}`);
      await page.locator('[data-choice="seg-Send-to-Claude"] input[value=on]').check();
      await page.waitForFunction(() => document.querySelector("[data-send-count]").textContent === "New ones go as they come. One you stopped stays here.");
      const uid = members.find((f) => f.urls.thumb && f.cloud === "off").uid;
      await page.evaluate((u) => (location.hash = `#/loupe/${u}`), uid);
      await page.locator("#loupe details.about summary").click();
      const state = page.locator("#loupe [data-cloud-state]");
      await page.waitForFunction(() => document.querySelector("#loupe [data-cloud-state]")?.dataset.cloudState === "goes");
      await page.locator("#loupe .cloud-row .toggle").click();
      await page.waitForFunction(() => document.querySelector("#loupe [data-cloud-state]")?.dataset.cloudState === "held");
      assert.equal(await state.innerText(), "stopped for this picture");
      assert.equal(await page.locator("#loupe [data-cloud-mark]").count(), 0);
      assert.ok(await until(() => /^cloud: off\ncloud_by: owner$/m.test(app.frameText(uid))), app.frameText(uid));
      await page.reload();
      await page.waitForSelector("#loupe [data-view=loupe]");
      await page.waitForFunction(() => document.querySelector("#loupe [data-cloud-state]")?.dataset.cloudState === "held");
    } finally {
      await app.api("PATCH", `/api/strips/${slug}`, { cloud: null });
      await app.api("PATCH", "/api/config/cloud", { enabled: false });
      await context.close();
    }
  });

  test("the sweep day and the let-go time are chosen in Settings and stay; every line about AI tools is there", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/settings" });
    const seg = (name, v) => page.locator(`[data-choice="seg-${name}"] input[value="${v}"]`);
    await seg("Sweep", 3).waitFor();
    assert.equal(await seg("Let-go", 30).isChecked(), true);
    await seg("Sweep", 3).check();
    await seg("Let-go", 90).check();
    assert.ok(await until(() => {
      const c = JSON.parse(readFileSync(join(app.state, "config.json"), "utf8"));
      return c.sweep_weekday === 3 && c.letgo_days === 90;
    }));
    await page.reload();
    await seg("Sweep", 3).waitFor();
    assert.equal(await seg("Sweep", 3).isChecked(), true);
    assert.equal(await seg("Let-go", 90).isChecked(), true);
    const text = await page.locator("[data-view=settings]").innerText();
    assert.match(text, /Older ones are deleted for good each night\./);
    assert.match(text, /AI tools\s+read the references they ask for, pictures included/);
    assert.match(text, /Keep a region\s+⌃⌘K/);
    assert.deepEqual(serious(await axeRun(page)), []);
    await context.close();
  });

  test("setup names four ways to keep", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/setup/first-keep" });
    await page.locator(".keep-ways li").first().waitFor();
    assert.deepEqual(await page.locator(".keep-ways .way-key").allInnerTexts(), ["part of the screen", "a web page", "a file", "from the terminal"]);
    await context.close();
  });

  test("search lists every group that matches, above the results", async () => {
    for (let i = 0; i < 6; i++) await app.api("POST", "/api/strips", { title: `poster set ${i}` });
    const { page, context } = await openApp(browser, app, { hash: "#/deep?q=poster" });
    await page.locator(".group-hits a").nth(5).waitFor();
    const want = (await app.api("GET", "/api/strips")).json.items.filter((g) => `${g.title} ${g.fixer ?? ""} ${g.slug}`.toLowerCase().includes("poster")).length;
    assert.equal(await page.locator(".group-hits a").count(), want);
    await page.waitForTimeout(600); // the drawer has faded in, so contrast is measured on its final colours
    assert.deepEqual(serious(await axeRun(page)), []);
    await context.close();
  });

  test("on touch a group says why it is here, on the table and in Deep", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(app.authUrl);
    await page.waitForSelector("html[data-ready]");
    const why = page.locator("[data-view=table] [data-ledge=pinned] [data-why]").first();
    assert.equal(await why.evaluate((e) => Number(getComputedStyle(e).opacity)), 1);
    assert.ok((await why.boundingBox()).width > 40, "there is room to read it");
    await page.evaluate(() => (location.hash = "#/deep"));
    const deep = page.locator("#deep [data-why]").first();
    await deep.waitFor();
    assert.equal(await deep.evaluate((e) => Number(getComputedStyle(e).opacity)), 1);
    assert.ok((await deep.boundingBox()).width > 40);
    await context.close();
  });

  test("the sweep says why it proposes a group", async () => {
    const day = JSON.parse(readFileSync(join(app.state, "config.json"), "utf8"));
    writeFileSync(join(app.state, "config.json"), JSON.stringify({ ...day, sweep_weekday: new Date().getDay() }));
    const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
    await page.waitForSelector("[data-view=sweep]");
    const why = page.locator(".proposal [data-why]");
    await why.waitFor();
    assert.ok((await why.innerText()).trim().length > 3);
    await context.close();
  });
});
