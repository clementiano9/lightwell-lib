// @dr DR-23
import assert from "node:assert/strict";
import { after, before, describe, test } from "./_node.mjs";
import { axeRun, go, launch, openApp, openDials, serious, startApp } from "./_harness.mjs";

describe("accessibility and motion", () => {
  let browser;
  let app;
  let sheetId;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 80 });
    sheetId = JSON.parse(app.cli("digest", "--for", "warm poster", "--save", "--json").stdout).sheet_id;
    await app.api("POST", "/api/strips", { title: "late light" });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  const views = (uid) => [
    ["table", "#/table"],
    ["loupe", `#/loupe/${uid}`],
    ["deep", "#/deep"],
    ["deep results", "#/deep?q=warm"],
    ["sheets", `#/sheets/${sheetId}`],
    ["sweep", "#/sweep"],
    ["group", "#/group/dusk-and-grain"],
    ["settings", "#/settings"],
    ["settings about", "#/settings/about"],
    ["setup", "#/setup"],
  ];

  for (const scheme of ["light", "dark"]) {
    test(`axe reports no serious or critical violations in ${scheme}`, async () => {
      const { page, context } = await openApp(browser, app, { colorScheme: scheme });
      const uid = await page.locator("[data-ledge=pinned] button.frame").first().getAttribute("data-frame");
      const report = {};
      for (const [name, hash] of views(uid)) {
        await go(page, hash);
        await page.waitForTimeout(700);
        await page.evaluate(() => document.fonts.ready);
        const v = await axeRun(page);
        report[name] = serious(v);
      }
      const bad = Object.entries(report).filter(([, v]) => v.length);
      assert.deepEqual(bad, [], JSON.stringify(bad, null, 1));
      await context.close();
    });
  }

  for (const scheme of ["light", "dark"]) {
    test(`axe is clean in ${scheme} with the loupe and sheet disclosures open and a slider set`, async () => {
      const { page, context } = await openApp(browser, app, { colorScheme: scheme });
      const uid = await page.locator("[data-ledge=pinned] button.frame").first().getAttribute("data-frame");
      await openDials(page);
      await page.locator("[data-dial=temperature]").fill("0.8");
      const panel = serious(await axeRun(page));
      await go(page, `#/loupe/${uid}`);
      await page.waitForSelector("#loupe details.about summary");
      await page.locator("#loupe details.about summary").click();
      await page.locator("#loupe .hex").first().focus();
      await page.waitForTimeout(500);
      const loupe = serious(await axeRun(page));
      await go(page, `#/sheets/${sheetId}`);
      await page.waitForSelector("[data-sheet] details.received summary");
      await page.locator("[data-sheet] details.received summary").click();
      await page.waitForTimeout(500);
      const sheets = serious(await axeRun(page));
      await go(page, `#/loupe/${uid}`);
      await page.waitForSelector("#loupe [data-add=tag]");
      await page.locator("#loupe [data-add=tag]").click();
      await page.waitForTimeout(300);
      const edit = serious(await axeRun(page));
      assert.deepEqual({ panel, loupe, sheets, edit }, { panel: [], loupe: [], sheets: [], edit: [] });
      await context.close();
    });
  }

  test("the keyboard alone: slash, type, Enter, ArrowRight, Enter opens a loupe, Esc returns", async () => {
    const { page, context } = await openApp(browser, app);
    await page.locator("#main").focus();
    await page.keyboard.press("/");
    assert.equal(await page.evaluate(() => document.activeElement.id), "q");
    await page.keyboard.type("warm");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#deep .results-grid button.frame");
    await page.waitForFunction(() => document.activeElement?.matches?.("#deep button.frame"));
    const first = await page.evaluate(() => document.activeElement.dataset.frame);
    await page.keyboard.press("ArrowRight");
    const second = await page.evaluate(() => document.activeElement.dataset.frame);
    assert.notEqual(second, first);
    await page.keyboard.press("Enter");
    await page.waitForSelector("#loupe [data-view=loupe]");
    assert.equal(await page.evaluate(() => location.hash), `#/loupe/${second}`);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#loupe", { state: "hidden" });
    await page.waitForFunction((u) => document.activeElement?.dataset?.frame === u, second);
    assert.equal(await page.evaluate(() => location.hash), "#/deep?q=warm");
    await context.close();
  });

  test("tab order: skip link first, then the bar, then the table", async () => {
    const { page, context } = await openApp(browser, app);
    await page.keyboard.press("Tab");
    assert.match(await page.evaluate(() => document.activeElement.textContent), /Skip to the table/);
    const seen = [];
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      seen.push(await page.evaluate(() => document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent.trim().slice(0, 24)));
    }
    assert.equal(seen[0], "Lightwell");
    assert.ok(seen.includes("Fade by colour and light") && seen.includes("deep") && seen.includes("settings"), seen.join(" | "));
    assert.ok(seen.indexOf("Fade by colour and light") < seen.indexOf("deep"), seen.join(" | "));
    await context.close();
  });

  test("the focus ring is visible on frames, dials and links", async () => {
    const { page, context } = await openApp(browser, app);
    await page.locator("#main").focus();
    await page.keyboard.press("Tab");
    await openDials(page);
    for (const sel of ["button.frame", "[data-dial=temperature]", ".places a"]) {
      await page.locator(sel).first().focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      const ring = await page.evaluate((s) => {
        const el = document.activeElement;
        const cs = getComputedStyle(el);
        return [cs.outlineStyle, parseFloat(cs.outlineWidth)];
      }, sel);
      assert.equal(ring[0], "solid", sel);
      assert.ok(ring[1] >= 2, `${sel} ring ${ring}`);
    }
    await context.close();
  });

  test("landmarks and names: banner, navigation, search, main", async () => {
    const { page, context } = await openApp(browser, app);
    assert.equal(await page.locator("header").count(), 1);
    assert.equal(await page.locator('[role=search], form[role="search"]').count(), 1);
    assert.equal(await page.locator("nav[aria-label=Places]").count(), 1);
    assert.equal(await page.locator("main").count(), 1);
    assert.equal(await page.locator("h1").count() >= 1, true);
    const unnamed = await page.evaluate(() => [...document.querySelectorAll("button, a[href], input, select, textarea")].filter((e) => !e.closest("[inert],[hidden]")).filter((e) => !(e.getAttribute("aria-label") || e.textContent.trim() || e.labels?.length || e.getAttribute("title") || e.getAttribute("placeholder"))).map((e) => e.outerHTML.slice(0, 80)));
    assert.deepEqual(unnamed, []);
    await context.close();
  });

  test("a frame is named by its title, type, mood and date, and by its finish", async () => {
    const { page, context } = await openApp(browser, app);
    const names = await page.locator("button.frame").evaluateAll((els) => els.map((e) => [e.dataset.state, e.getAttribute("aria-label")]));
    for (const [state, name] of names) {
      assert.match(name, /, kept \d+ \w{3}/);
      if (state === "latent" || state === "developing") assert.match(name, /, developing$/);
      else assert.doesNotMatch(name, /developing/);
    }
    await context.close();
  });

  test("with reduced motion nothing transitions or animates", async () => {
    const { page, context } = await openApp(browser, app, { reducedMotion: "reduce" });
    const check = async () =>
      page.evaluate(() => {
        const long = (v) => v.split(",").some((x) => parseFloat(x) > 0);
        const bad = [];
        for (const el of document.querySelectorAll("*")) {
          for (const pseudo of [null, "::before", "::after"]) {
            const cs = getComputedStyle(el, pseudo);
            if (long(cs.transitionDuration) || long(cs.animationDuration)) bad.push(`${el.tagName.toLowerCase()}.${el.className}${pseudo ?? ""}`);
          }
        }
        return bad.slice(0, 5);
      });
    assert.deepEqual(await check(), []);
    await go(page, "#/deep");
    await page.waitForSelector("#deep [data-view=deep]");
    assert.deepEqual(await check(), []);
    const uid = await page.locator("#deep button.frame").first().getAttribute("data-frame");
    await go(page, `#/loupe/${uid}`);
    await page.waitForSelector("#loupe [data-view=loupe]");
    assert.deepEqual(await check(), []);
    await context.close();
  });

  test("the in-app motion setting does the same", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/settings/about" });
    await page.waitForSelector('[data-view=settings] [data-choice="seg-Motion"] input');
    await page.locator('[data-choice="seg-Motion"] input[value=reduce]').check();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), "reduce");
    const bad = await page.evaluate(() => [...document.querySelectorAll("*")].filter((el) => parseFloat(getComputedStyle(el).transitionDuration) > 0).length);
    assert.equal(bad, 0);
    await page.locator('[data-choice="seg-Motion"] input[value=""]').check();
    await context.close();
  });

  test("dark and light follow the system, and the setting overrides it", async () => {
    const { page, context } = await openApp(browser, app, { colorScheme: "dark", hash: "#/settings/about" });
    const paper = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.equal(await paper(), "rgb(35, 31, 28)");
    await page.waitForSelector('[data-choice="seg-Theme"] input');
    await page.locator('[data-choice="seg-Theme"] input[value=light]').check();
    assert.equal(await paper(), "rgb(241, 230, 223)");
    await page.locator('[data-choice="seg-Theme"] input[value=""]').check();
    assert.equal(await paper(), "rgb(35, 31, 28)");
    await context.close();
  });
});
