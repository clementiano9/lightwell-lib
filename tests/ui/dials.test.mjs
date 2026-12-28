// @dr DR-23 DR-24
import assert from "node:assert/strict";
import { after, before, describe, test } from "./_node.mjs";
import { launch, openApp, openDials, shot, startApp } from "./_harness.mjs";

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

  const opacities = (page, uids) =>
    page.evaluate((list) => list.map((u) => Number(getComputedStyle(document.querySelector(`[data-view=table] button.frame[data-frame="${u}"]`)).opacity)), uids);

  test("two labelled range controls, each with its two ends, a name and an aria-label", async () => {
    const { page, context } = await openApp(browser, app);
    await openDials(page);
    for (const [kind, name, ends, label] of [
      ["temperature", "colour", ["warm", "cool"], "Colour, warm to cool"],
      ["brightness", "light", ["dusk", "noon"], "Light, dusk to noon"],
    ]) {
      const dial = page.locator(`lw-dial[kind=${kind}]`);
      assert.equal((await dial.locator(".dial-name").innerText()).trim(), name);
      assert.deepEqual(await dial.locator(".dial-end").allInnerTexts(), ends, "the ends are named");
      assert.ok(await dial.locator(".dial-end").evaluateAll((e) => e.every((x) => x.scrollWidth <= x.clientWidth)), "and nothing is cut");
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

  test("the button names what it does in a tip, and opens and closes the sliders", async () => {
    const { page, context } = await openApp(browser, app);
    const button = page.locator("#light-btn");
    assert.equal((await button.innerText()).trim(), "colour and light");
    assert.equal(await page.locator("#dials").isVisible(), false, "closed at rest");
    await button.hover();
    await page.locator("#tip").waitFor();
    assert.equal(await page.locator("#tip").innerText(), "Fade by colour and light");
    assert.equal(await button.getAttribute("aria-label"), "Fade by colour and light");
    await button.click();
    assert.equal(await button.getAttribute("aria-expanded"), "true");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.dial), "temperature", "the hand lands on the first slider");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#dials").isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), "light-btn", "and goes back to the button");
    await button.click();
    await page.mouse.click(700, 700);
    assert.equal(await page.locator("#dials").isVisible(), false, "a press outside closes it");
    await context.close();
  });

  test("the warm end is on the left: sliding there keeps warm frames and fades cool ones", async () => {
    const all = (await app.api("GET", "/api/clips?limit=100")).json.items;
    const { page, context } = await openApp(browser, app);
    const shown = new Set(await page.locator("[data-view=table] button.frame").evaluateAll((els) => els.map((e) => e.dataset.frame)));
    const warm = all.filter((f) => shown.has(f.uid) && f.light && f.light.temperature >= 0.7).map((f) => f.uid);
    const cool = all.filter((f) => shown.has(f.uid) && f.light && f.light.temperature <= 0.3).map((f) => f.uid);
    assert.ok(warm.length && cool.length, `the table shows warm ${warm.length} and cool ${cool.length}`);
    await openDials(page);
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
    await openDials(page);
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
    await openDials(page);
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

  test("a set slider stays marked on its button after the panel closes, on every view", async () => {
    const { page, context } = await openApp(browser, app);
    const marked = () => page.locator("#light-btn").evaluate((e) => getComputedStyle(e, "::after").content !== "none" && e.classList.contains("is-set"));
    assert.equal(await marked(), false);
    await openDials(page);
    await page.locator("[data-dial=temperature]").fill("0.8");
    await page.keyboard.press("Escape");
    assert.equal(await marked(), true);
    await page.evaluate(() => (location.hash = "#/sheets"));
    await page.waitForSelector("[data-view=sheets]");
    assert.equal(await marked(), true, "the slider is still off-centre on the next view");
    await openDials(page);
    assert.equal(await page.locator("#dial-reset").isVisible(), true);
    await context.close();
  });

  test("the panel closes when an image opens, and the bar behind it cannot be reached", async () => {
    const { page, context } = await openApp(browser, app);
    await openDials(page);
    const uid = await page.locator("button.frame[data-frame]").first().getAttribute("data-frame");
    await page.evaluate((u) => (location.hash = `#/loupe/${u}`), uid);
    await page.waitForSelector("#loupe [data-note]");
    assert.equal(await page.locator("#dials").isVisible(), false);
    assert.equal(await page.evaluate(() => document.querySelector("#top").inert), true);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#loupe", { state: "hidden" });
    assert.equal(await page.evaluate(() => document.querySelector("#top").inert), false);
    await context.close();
  });

  test("without storage the sliders still work, and nothing throws", async () => {
    const { page, context, seen } = await openApp(browser, app, { signedIn: false });
    await context.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError"); } });
    });
    await page.goto(app.authUrl);
    await page.waitForSelector("html[data-ready]");
    await openDials(page);
    await page.locator("[data-dial=brightness]").fill("0.1");
    assert.equal(await page.locator("[data-dial=brightness]").getAttribute("aria-valuetext"), "dusk");
    await page.waitForTimeout(160);
    assert.ok((await page.locator("[data-view=table] button.frame.dim").count()) > 0);
    assert.deepEqual(seen.errors, []);
    await context.close();
  });

  test("no exclamation mark, emoji or dash in the strings of the sliders", async () => {
    const { page, context } = await openApp(browser, app);
    await openDials(page);
    const strings = await page.evaluate(() => {
      const out = [document.querySelector("#dials").innerText, document.querySelector("#light-btn").innerText];
      for (const el of document.querySelectorAll("#top [title], #top [aria-label], #dials [aria-label]")) out.push(el.getAttribute("title") ?? "", el.getAttribute("aria-label") ?? "");
      return out;
    });
    assert.ok(strings.join(" ").length > 100);
    for (const text of strings) assert.doesNotMatch(text, /[!\u2013\u2014]|\p{Extended_Pictographic}/u, text);
    await context.close();
  });

  test("on a narrow window the sliders open behind the same button, as an icon with its name", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 390, height: 844 } });
    const button = page.locator("#light-btn");
    assert.equal((await button.innerText()).trim(), "");
    assert.equal(await button.getAttribute("aria-label"), "Fade by colour and light");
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
