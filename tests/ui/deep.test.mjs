// @dr DR-20 DR-23
import assert from "node:assert/strict";
import { after, before, describe, test } from "./_node.mjs";
import { go, launch, openApp, shot, startApp } from "./_harness.mjs";

describe("deep", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 140 });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  test("a search for dusk puts a visual frame first", async () => {
    const { page, context } = await openApp(browser, app);
    await page.locator("#q").fill("dusk");
    await page.waitForSelector("#deep [data-view=deep] .results-grid button.frame");
    const first = page.locator("#deep .results-grid button.frame").first();
    assert.equal(await first.locator("img").count(), 1, "the first result has a picture");
    assert.equal(await page.evaluate(() => location.hash), "#/deep?q=dusk");
    // the table underneath did not move
    assert.equal(await page.locator("[data-view=table]").count(), 1);
    await shot(page, "deep-search");
    await context.close();
  });

  test("a row has its tab stop the moment it is on the page, not once the whole drawer has loaded", async () => {
    const uids = (await app.api("GET", "/api/clips?limit=12")).json.items.map((f) => f.uid);
    assert.equal((await app.api("POST", "/api/strips", { title: "tab stop probe", members: uids })).status, 201);
    const { page, context } = await openApp(browser, app);
    await page.evaluate(() => {
      window.__noStop = [];
      const check = () => {
        for (const ul of document.querySelectorAll("#deep ul.row")) {
          const btns = ul.querySelectorAll("button.frame");
          if (btns.length && ![...btns].some((b) => b.tabIndex === 0)) window.__noStop.push(ul.getAttribute("aria-label"));
        }
      };
      new MutationObserver(check).observe(document.getElementById("deep"), { childList: true, subtree: true });
    });
    await go(page, "#/deep");
    await page.waitForSelector("#deep[data-ready]");
    assert.ok((await page.locator("#deep [data-ledge=deep-group]").count()) >= 1, "the demo library has groups that are not on the table");
    assert.deepEqual(await page.evaluate(() => window.__noStop), []);
    await context.close();
  });

  test("no total count anywhere in deep", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/deep?q=screenshot" });
    await page.waitForSelector("#deep .results-grid button.frame");
    const text = await page.locator("#deep").innerText();
    assert.doesNotMatch(text, /\b\d+\s*(of|results?|items?|frames?|matches|found)\b/i);
    assert.doesNotMatch(text, /\bof \d+\b/i);
    await go(page, "#/deep");
    await page.waitForSelector("#deep .months .month");
    const rest = await page.locator("#deep").innerText();
    assert.doesNotMatch(rest, /\b\d+\s*(of|results?|items?|frames?|matches|found)\b/i);
    await context.close();
  });

  test("the next page loads when the list is scrolled to its end", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 700, height: 520 }, hash: "#/deep?q=screenshot" });
    await page.waitForSelector("#deep .results-grid button.frame");
    const first = await page.locator("#deep .results-grid button.frame").count();
    assert.equal(first, 24);
    await page.locator("#deep").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.waitForFunction(() => document.querySelectorAll("#deep .results-grid button.frame").length > 24);
    const second = await page.locator("#deep .results-grid button.frame").count();
    assert.ok(second > first && second <= 50, `second page: ${second}`);
    await context.close();
  });

  test("Enter on a result opens the loupe and Esc comes back to the results", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/deep?q=warm" });
    await page.waitForSelector("#deep .results-grid button.frame");
    const first = page.locator("#deep .results-grid button.frame").first();
    const uid = await first.getAttribute("data-frame");
    await first.focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector("#loupe [data-view=loupe]");
    assert.equal(await page.evaluate(() => location.hash), `#/loupe/${uid}`);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#loupe", { state: "hidden" });
    assert.equal(await page.evaluate(() => location.hash), "#/deep?q=warm");
    await page.waitForFunction((u) => document.activeElement?.dataset?.frame === u, uid);
    await context.close();
  });

  test("Esc clears the query first, then closes deep", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/deep?q=warm" });
    await page.waitForSelector("#deep .results-grid button.frame");
    await page.locator("#q").focus();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => location.hash === "#/deep");
    assert.equal(await page.locator("#q").inputValue(), "");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => location.hash === "#/table");
    await page.waitForSelector("#deep", { state: "hidden" });
    await context.close();
  });

  test("a result says why it matched on hover and on focus", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/deep?q=warm" });
    await page.waitForSelector("#deep .results-grid button.frame");
    const tip = page.locator("#deep .res .matched").first();
    assert.equal(await tip.isVisible(), false);
    await page.locator("#deep .res button.frame").first().focus();
    assert.equal(await tip.isVisible(), true);
    assert.match(await tip.innerText(), /^matched: /);
    await context.close();
  });

  test("nothing matches: the owner says so, and nothing is made up", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/deep?q=zxqvbn" });
    await page.waitForSelector("#deep .no-match");
    assert.equal((await page.locator("#deep .no-match").innerText()).trim(), "I don't have anything I called that.");
    assert.equal(await page.locator("#deep button.frame").count(), 0);
    await context.close();
  });

  test("dials dim results in place", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/deep?q=screenshot" });
    await page.waitForSelector("#deep .results-grid button.frame");
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(450); // the drawer's slide is 280 ms
    const positions = () => page.locator("#deep .results-grid button.frame").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top * 10 + e.getBoundingClientRect().left)));
    const before = await positions();
    await page.locator("[data-dial=brightness]").fill("0");
    await page.waitForTimeout(200);
    const opac = await page.locator("#deep .results-grid button.frame").evaluateAll((els) => els.map((e) => Number(getComputedStyle(e).opacity)));
    assert.ok(opac.some((o) => o <= 0.3), "some results are dimmed");
    assert.ok(opac.some((o) => o === 1), "some results stay");
    assert.deepEqual(await positions(), before);
    await context.close();
  });

  test("keep as a group saves the search as an unpinned group that waits in deep, and it can be pinned", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/deep?q=poster" });
    await page.waitForSelector("#deep .results-grid button.frame");
    await page.locator("#deep [data-act=keep-group]").click();
    await page.waitForFunction(() => /Kept as a group in Deep: poster/.test(document.querySelector("#quiet")?.textContent ?? ""));
    const strips = (await app.api("GET", "/api/strips")).json.items;
    const mine = strips.find((s) => s.title === "poster");
    assert.ok(mine, "the group exists");
    assert.equal(mine.pinned, false);
    await go(page, "#/deep");
    await page.waitForSelector("#deep [data-ledge=deep-group][data-strip=poster]");
    const tableBefore = await page.locator("[data-ledge=pinned]").count();
    assert.equal(tableBefore, 3);
    await page.locator("#deep [data-strip=poster] [data-act=pin]").click();
    await page.waitForFunction(() => document.querySelectorAll("[data-ledge=pinned]").length === 4);
    const order = await page.evaluate(() => [...document.querySelectorAll("[data-ledge=pinned]")].map((e) => e.dataset.strip));
    assert.equal(order[order.length - 1], "poster", "it joins the bottom of the pinned run");
    await context.close();
  });

  test("deep at rest lays the months out newest first and opens a month in place", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/deep" });
    await page.waitForSelector("#deep .months .month");
    const months = await page.locator("#deep .month").evaluateAll((els) => els.map((e) => e.dataset.month));
    const sorted = [...months].sort().reverse();
    assert.deepEqual(months, sorted);
    const one = page.locator("#deep .month").first();
    const before = await one.locator("button.frame").count();
    await one.locator("[data-act=month]").click();
    await page.waitForFunction(() => document.querySelector("#deep .month [data-act=month]")?.textContent === "close the month");
    const after = await one.locator("button.frame").count();
    assert.ok(after >= before);
    await shot(page, "deep");
    await context.close();
  });
});
