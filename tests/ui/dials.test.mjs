// @dr DR-23 DR-24
import assert from "node:assert/strict";
import { after, before, describe, test } from "./_node.mjs";
import { launch, openApp, shot, startApp } from "./_harness.mjs";

const HINT = "Slide to fade the frames that don't match. Colour runs warm to cool, light runs dusk to noon.";

describe("colour and light sliders", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 60 });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  const hintVisible = (page) => page.locator("#dial-hint").isVisible();
  const opacities = (page, uids) =>
    page.evaluate((list) => list.map((u) => Number(getComputedStyle(document.querySelector(`[data-view=table] button.frame[data-frame="${u}"]`)).opacity)), uids);

  test("two labelled range controls, each with its two ends, a name and an aria-label", async () => {
    const { page, context } = await openApp(browser, app);
    for (const [kind, name, ends, label] of [
      ["temperature", "colour", ["warm", "cool"], "Colour, warm to cool"],
      ["brightness", "light", ["dusk", "noon"], "Light, dusk to noon"],
    ]) {
      const dial = page.locator(`lw-dial[kind=${kind}]`);
      assert.equal((await dial.locator(".dial-name").innerText()).trim(), name);
      assert.deepEqual(await dial.locator(".dial-end").allInnerTexts(), ends);
      const input = dial.locator("input[type=range]");
      assert.equal(await input.getAttribute("aria-label"), label);
      const x = await dial.evaluate((e) => {
        const left = (sel) => e.querySelector(sel).getBoundingClientRect().left;
        return [left(".is-start"), left("input"), left(".is-end")];
      });
      assert.ok(x[0] < x[1] && x[1] < x[2], `${ends[0]} is on the left of the track and ${ends[1]} on the right: ${x}`);
    }
    assert.equal(await page.locator("lw-dial .knob").count(), 0, "the clock-like dials are gone");
    await shot(page, "table-sliders");
    await context.close();
  });

  test("each control explains itself in a tooltip", async () => {
    const { page, context } = await openApp(browser, app);
    const warm = page.locator("lw-dial[kind=temperature]");
    const light = page.locator("lw-dial[kind=brightness]");
    assert.equal(await warm.getAttribute("title"), "Slide to fade the frames that don't match. Colour runs warm to cool.");
    assert.equal(await light.getAttribute("title"), "Slide to fade the frames that don't match. Light runs dusk to noon.");
    assert.equal(await warm.locator("input").getAttribute("title"), await warm.getAttribute("title"));
    assert.equal(await light.locator("input").getAttribute("title"), await light.getAttribute("title"));
    await context.close();
  });

  test("the warm end is on the left: sliding there keeps warm frames and fades cool ones", async () => {
    const all = (await app.api("GET", "/api/clips?limit=100")).json.items;
    const { page, context } = await openApp(browser, app);
    const shown = new Set(await page.locator("[data-view=table] button.frame").evaluateAll((els) => els.map((e) => e.dataset.frame)));
    const warm = all.filter((f) => shown.has(f.uid) && f.light && f.light.temperature >= 0.7).map((f) => f.uid);
    const cool = all.filter((f) => shown.has(f.uid) && f.light && f.light.temperature <= 0.3).map((f) => f.uid);
    assert.ok(warm.length && cool.length, `the table shows warm ${warm.length} and cool ${cool.length}`);
    await page.locator("[data-dial=temperature]").fill("0");
    await page.waitForTimeout(160);
    assert.ok((await opacities(page, warm)).every((o) => o > 0.9), "warm frames stay");
    assert.ok((await opacities(page, cool)).every((o) => o <= 0.3), "cool frames fade");
    await page.locator("[data-dial=temperature]").fill("1");
    await page.waitForTimeout(160);
    assert.ok((await opacities(page, warm)).every((o) => o <= 0.3), "at the cool end the warm ones fade");
    assert.ok((await opacities(page, cool)).every((o) => o > 0.9), "and the cool ones stay");
    await context.close();
  });

  test("the keyboard moves a slider toward the end the arrow points at, and says where it is", async () => {
    const { page, context } = await openApp(browser, app);
    const temp = page.locator("[data-dial=temperature]");
    await temp.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    assert.equal(await temp.inputValue(), "0.7");
    assert.equal(await temp.getAttribute("aria-valuetext"), "a little cool");
    await page.keyboard.press("Home");
    assert.equal(await temp.inputValue(), "0");
    assert.equal(await temp.getAttribute("aria-valuetext"), "warm");
    await page.keyboard.press("End");
    assert.equal(await temp.getAttribute("aria-valuetext"), "cool");
    await page.keyboard.press("Backspace");
    assert.equal(await temp.getAttribute("aria-valuetext"), "any colour");
    const light = page.locator("[data-dial=brightness]");
    await light.focus();
    await page.keyboard.press("End");
    assert.equal(await light.getAttribute("aria-valuetext"), "noon");
    await page.keyboard.press("Home");
    assert.equal(await light.getAttribute("aria-valuetext"), "dusk");
    await context.close();
  });

  test("the old shortcuts still nudge the sliders", async () => {
    const { page, context } = await openApp(browser, app);
    await page.keyboard.press("Control+Alt+ArrowRight");
    assert.equal(await page.locator("[data-dial=temperature]").inputValue(), "0.6");
    await page.keyboard.press("Control+Alt+ArrowDown");
    assert.equal(await page.locator("[data-dial=brightness]").inputValue(), "0.6");
    await page.keyboard.press("Control+Alt+0");
    assert.equal(await page.locator("[data-dial=temperature]").inputValue(), "0.5");
    assert.equal(await page.locator("[data-dial=brightness]").inputValue(), "0.5");
    await context.close();
  });

  test("reset shows only while a slider is off-centre, and puts both back", async () => {
    const all = (await app.api("GET", "/api/clips?limit=100")).json.items;
    const { page, context } = await openApp(browser, app);
    const reset = page.locator("#dial-reset");
    assert.equal(await reset.isVisible(), false, "centred: no reset");
    await page.locator("[data-dial=brightness]").fill("0.9");
    assert.equal(await reset.isVisible(), true, "light off-centre shows reset");
    assert.equal((await reset.innerText()).trim(), "reset");
    await reset.click();
    assert.equal(await reset.isVisible(), false);
    assert.equal(await page.locator("[data-dial=brightness]").inputValue(), "0.5");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.dial), "temperature", "focus lands on a slider");
    await page.locator("[data-dial=temperature]").fill("0.1");
    assert.equal(await reset.isVisible(), true, "colour off-centre shows reset");
    await page.waitForTimeout(160);
    const dimmed = await page.locator("[data-view=table] button.frame.dim").count();
    assert.ok(dimmed > 0, "some frames faded");
    await reset.click();
    await page.waitForTimeout(160);
    assert.equal(await page.locator("[data-view=table] button.frame.dim").count(), 0, "every frame is back");
    assert.equal(all.length > 0, true);
    await context.close();
  });

  test("the hint shows the first time in the owner's words and goes after the first slide", async () => {
    const { page, context } = await openApp(browser, app);
    assert.equal(await hintVisible(page), true);
    assert.match((await page.locator("#dial-hint").innerText()).replace(/\s+/g, " "), new RegExp(`^${HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    const header = await page.evaluate(() => [document.querySelector("#top").getBoundingClientRect().bottom, document.querySelector("#dial-hint").getBoundingClientRect().top]);
    assert.ok(header[1] >= header[0] - 1, "under the header");
    const tops = () => page.locator("[data-view=table] button.frame").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    const before = await tops();
    await page.locator("[data-dial=temperature]").fill("0.7");
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#dial-hint")).visibility === "hidden", null, { timeout: 2000 });
    assert.equal(await hintVisible(page), false);
    assert.deepEqual(await tops(), before, "the table does not jump when the hint goes");
    assert.equal(await page.evaluate(() => localStorage.getItem("lw-dial-hint-seen")), "true");
    await page.reload();
    await page.waitForSelector("html[data-ready]");
    assert.equal(await hintVisible(page), false, "remembered");
    await context.close();
    const fresh = await openApp(browser, app);
    assert.equal(await hintVisible(fresh.page), true, "a new browser sees it again");
    await fresh.context.close();
  });

  test("got it puts the hint away without a slide", async () => {
    const { page, context } = await openApp(browser, app);
    await page.locator("#dial-hint-ok").click();
    await page.waitForFunction(() => document.querySelector("#dial-hint").hidden, null, { timeout: 2000 });
    assert.equal(await page.evaluate(() => localStorage.getItem("lw-dial-hint-seen")), "true");
    assert.equal(await page.locator("[data-dial=temperature]").inputValue(), "0.5");
    await context.close();
  });

  test("the hint stays out of the loupe and is back when the loupe closes", async () => {
    const { page, context } = await openApp(browser, app);
    const uid = await page.locator("button.frame[data-frame]").first().getAttribute("data-frame");
    await page.evaluate((u) => (location.hash = `#/loupe/${u}`), uid);
    await page.waitForSelector("#loupe [data-note]");
    assert.equal(await hintVisible(page), false);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#loupe", { state: "hidden" });
    assert.equal(await hintVisible(page), true);
    await context.close();
  });

  test("a slid hint folds away with the next view, and the sliders keep working there", async () => {
    const { page, context } = await openApp(browser, app);
    await page.locator("[data-dial=temperature]").fill("0.8");
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#dial-hint")).visibility === "hidden");
    assert.equal(await page.evaluate(() => document.querySelector("#dial-hint").hidden), false, "its line is still held while the hand is on the slider");
    await page.evaluate(() => (location.hash = "#/sheets"));
    await page.waitForSelector("[data-view=sheets]");
    assert.equal(await page.evaluate(() => document.querySelector("#dial-hint").hidden), true);
    assert.equal(await page.locator("#dial-reset").isVisible(), true, "the slider is still off-centre on the next view");
    await context.close();
  });

  test("without storage the sliders and the hint still work, and nothing throws", async () => {
    const { page, context, seen } = await openApp(browser, app, { signedIn: false });
    await context.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError"); } });
    });
    await page.goto(app.authUrl);
    await page.waitForSelector("html[data-ready]");
    assert.equal(await hintVisible(page), true);
    await page.locator("[data-dial=brightness]").fill("0.1");
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#dial-hint")).visibility === "hidden", null, { timeout: 2000 });
    assert.equal(await page.locator("[data-dial=brightness]").getAttribute("aria-valuetext"), "dusk");
    await page.waitForTimeout(160);
    assert.ok((await page.locator("[data-view=table] button.frame.dim").count()) > 0);
    assert.deepEqual(seen.errors, []);
    await context.close();
  });

  test("no exclamation mark, emoji or dash in the strings of the sliders", async () => {
    const { page, context } = await openApp(browser, app);
    const strings = await page.evaluate(() => {
      const out = [document.querySelector("#dial-hint").innerText, document.querySelector("#dials").innerText, document.querySelector("#light-btn").innerText];
      for (const el of document.querySelectorAll("#top [title], #top [aria-label]")) out.push(el.getAttribute("title") ?? "", el.getAttribute("aria-label") ?? "");
      return out;
    });
    assert.ok(strings.join(" ").length > 100);
    for (const text of strings) assert.doesNotMatch(text, /[!\u2013\u2014]|\p{Extended_Pictographic}/u, text);
    await context.close();
  });

  test("on a narrow window the sliders open behind one colour and light button", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 390, height: 844 } });
    const button = page.locator("#light-btn");
    assert.equal((await button.innerText()).trim(), "colour and light");
    assert.equal(await page.locator("#dials").isVisible(), false);
    await button.click();
    assert.equal(await button.getAttribute("aria-expanded"), "true");
    assert.equal(await page.locator("lw-dial[kind=temperature]").isVisible(), true);
    assert.equal(await page.locator("lw-dial[kind=brightness]").isVisible(), true);
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll("lw-dial")].every((e) => e.getBoundingClientRect().right <= window.innerWidth));
    assert.ok(fits, "no sideways scroll");
    await context.close();
  });
});
