// @dr DR-22 DR-26
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "./_node.mjs";
import { launch, openApp, shot, startApp } from "./_harness.mjs";

const CSP = "default-src 'self'; img-src 'self' data: blob:; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'";

describe("shell, router, auth", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 40 });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  test("frameFile skips the dot temp files the daemon leaves beside a frame while it writes", async () => {
    const [first] = (await app.api("GET", "/api/clips?limit=1")).json.items;
    const real = app.frameFile(first.uid);
    assert.ok(real && !real.split("/").pop().startsWith("."));
    const tmp = join(app.home, "frames", `.${real.split("/").pop()}.tmp-1-abcd`);
    writeFileSync(tmp, `uid: ${first.uid}\n`);
    try {
      assert.equal(app.frameFile(first.uid), real);
      rmSync(tmp);
      assert.equal(app.frameFile(first.uid), real);
    } finally {
      rmSync(tmp, { force: true });
    }
  });

  test("without the cookie the browser gets a page that names `taste open`", async () => {
    const { page, context } = await openApp(browser, app, { signedIn: false });
    const res = await page.goto(`${app.base}/`);
    assert.equal(res.status(), 401);
    const text = await page.locator("body").innerText();
    assert.match(text, /taste open/);
    assert.equal(await page.locator("[data-view=table]").count(), 0);
    await shot(page, "gate");
    await context.close();
  });

  test("a wrong token on /auth never signs the browser in", async () => {
    const { page, context } = await openApp(browser, app, { signedIn: false });
    const res = await page.goto(`${app.base}/auth?t=${"0".repeat(64)}`);
    assert.equal(res.status(), 401);
    const again = await page.goto(`${app.base}/`);
    assert.equal(again.status(), 401);
    await context.close();
  });

  test("/auth?t= lands on the table", async () => {
    const { page, context, seen } = await openApp(browser, app);
    assert.ok(page.url().startsWith(`${app.base}/`), page.url());
    await page.waitForSelector("[data-view=table]");
    assert.equal(await page.locator("[data-view=table]").count(), 1);
    assert.deepEqual(seen.errors, []);
    await context.close();
  });

  test("the CSP header is the one in PRD 8", async () => {
    const { page, context } = await openApp(browser, app);
    const res = await page.goto(`${app.base}/`);
    assert.equal(res.headers()["content-security-policy"], CSP);
    const css = await page.request.get(`${app.base}/base.css`);
    assert.equal(css.status(), 200);
    assert.match(css.headers()["content-type"], /text\/css/);
    await context.close();
  });

  test("no request leaves 127.0.0.1, and the type is the bundled type", async () => {
    const { page, context, seen } = await openApp(browser, app);
    await page.reload();
    await page.waitForSelector("html[data-ready]");
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual([...seen.hosts], [`127.0.0.1:${app.port}`]);
    const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "")));
    assert.ok(fonts.includes("Newsreader"), `loaded: ${fonts}`);
    assert.ok(fonts.includes("Commissioner"), `loaded: ${fonts}`);
    const family = await page.evaluate(() => getComputedStyle(document.querySelector(".ledge-name")).fontFamily);
    assert.match(family, /Newsreader/);
    await context.close();
  });

  test("hash routes land on their views and Esc steps back", async () => {
    const { page, context } = await openApp(browser, app);
    for (const [hash, view] of [["#/sheets", "sheets"], ["#/sweep", "sweep"], ["#/settings", "settings"], ["#/setup", "setup"], ["#/table", "table"]]) {
      await page.evaluate((h) => (location.hash = h), hash);
      await page.waitForSelector(`[data-view=${view}]`);
    }
    await page.evaluate(() => (location.hash = "#/settings"));
    await page.waitForSelector("[data-view=settings]");
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-view=table]:not([hidden])");
    assert.equal(await page.evaluate(() => location.hash), "#/table");
    await context.close();
  });

  test("setup keeps the library steps and sends tool setup to the checklist", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/setup/ai-tools" });
    await page.waitForSelector("[data-view=setup][data-step=ai-tools]");
    const steps = await page.locator(".rail a").evaluateAll((els) => els.map((e) => e.textContent));
    assert.deepEqual(steps, ["folder", "first keep", "AI tools", "bring in", "done"]);
    const link = page.locator("[data-act=open-checklist]");
    assert.equal(await link.getAttribute("href"), "lightwell://setup");
    assert.equal((await link.innerText()).trim(), "Open the checklist");
    assert.equal(await page.locator("[data-tool]").count(), 4);
    assert.equal(await page.locator("[data-view=setup] .cmd").count(), 0, "no install commands to copy");
    const text = await page.locator("[data-view=setup]").innerText();
    assert.doesNotMatch(text, /taste install|[\u2013\u2014!]/);
    assert.equal(await page.locator("[data-view=setup] .back").getAttribute("href"), "#/setup/first-keep");
    for (const step of ["folder", "first-keep", "bring-in", "done"]) {
      await page.evaluate((s) => (location.hash = `#/setup/${s}`), step);
      await page.waitForSelector(`[data-view=setup][data-step=${step}]`);
      assert.doesNotMatch(await page.locator("[data-view=setup]").innerText(), /Screen Recording|permission|taste install/i);
    }
    await context.close();
  });

  test("a token rotated under an open window ends in the same page as no cookie", async () => {
    const own = await startApp({ frames: 12 });
    try {
      const { page, context } = await openApp(browser, own);
      own.cli("daemon", "rotate-token");
      await page.evaluate(() => (location.hash = "#/sheets"));
      await page.waitForSelector("[data-view=unauthorized]");
      assert.match(await page.locator("[data-view=unauthorized]").innerText(), /taste open/);
      await context.close();
    } finally {
      await own.stop();
    }
  });

  test("when the daemon stops, the window says so and does not pretend", async () => {
    const own = await startApp({ frames: 12 });
    try {
      const { page, context } = await openApp(browser, own);
      await own.kill();
      await page.evaluate(() => (location.hash = "#/sheets"));
      await page.waitForFunction(() => !document.querySelector("#banner").hidden);
      assert.match(await page.locator("#banner").innerText(), /Lightwell isn't running\. Open Lightwell from Applications, or run taste doctor\./);
      await context.close();
    } finally {
      await own.stop();
    }
  });

  test("the daemon API refuses a change without X-Lightwell, and the app sends it", async () => {
    const { page, context } = await openApp(browser, app);
    const bare = await page.evaluate(async () => {
      const r = await fetch("/api/reindex", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      return r.status;
    });
    assert.equal(bare, 403);
    const uid = await page.locator("button.frame[data-frame]").first().getAttribute("data-frame");
    await page.evaluate((u) => (location.hash = `#/loupe/${u}`), uid);
    await page.waitForSelector("[data-view=loupe] [data-note]");
    const saw = [];
    page.on("request", (r) => {
      if (r.method() === "PATCH") saw.push(r.headers()["x-lightwell"]);
    });
    await page.locator("[data-view=loupe] [data-note]").fill("shell check");
    await page.waitForTimeout(900);
    assert.deepEqual(saw, ["1"]);
    await context.close();
  });
});
