// @dr DR-23
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "./_node.mjs";
import { axeRun, go, launch, openApp, ROOT, serious, startApp } from "./_harness.mjs";

const SCALE = [0, 1, 2, 4, 8, 12, 16, 24, 32, 48, 64, 96];

// Where the first line of an element's text sits: a zero-size inline-block's bottom edge rests on the baseline.
const baselineOf = (page, sel) =>
  page.locator(sel).first().evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.cssText = "display:inline-block;width:0;height:0";
    el.insertBefore(probe, el.firstChild);
    const y = probe.getBoundingClientRect().bottom;
    probe.remove();
    return y;
  });

// The left edge of the glyphs' box (text-node range), not the element's padding box.
const textLeft = (page, sel) =>
  page.locator(sel).first().evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!n.textContent.trim()) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      return r.getClientRects()[0].left;
    }
    return NaN;
  });

describe("selectable list items and side borders", () => {
  let browser;
  let app;
  let sheetId;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 60 });
    app.cli("digest", "--for", "quiet settings screen", "--save", "--harness", "cursor");
    app.cli("digest", "--for", "grainy dusk menu", "--save", "--harness", "cli");
    sheetId = JSON.parse(app.cli("digest", "--for", "warm poster with soft cards", "--save", "--harness", "claude-code", "--json").stdout).sheet_id;
    await app.api("POST", "/api/strips", { title: "late light" });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  test("no element or pseudo-element in the app has a left or right border unless it is a box on all four sides", async () => {
    const { page, context } = await openApp(browser, app);
    const uid = await page.locator("[data-ledge=pinned] button.frame").first().getAttribute("data-frame");
    const found = [];
    const scan = () =>
      page.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll("body *")) {
          for (const pseudo of [null, "::before", "::after"]) {
            const cs = getComputedStyle(el, pseudo);
            if (pseudo && cs.content === "none") continue;
            const [t, r, b, l] = ["Top", "Right", "Bottom", "Left"].map((s) => (cs[`border${s}Style`] === "none" ? 0 : parseFloat(cs[`border${s}Width`])));
            if ((l > 0 || r > 0) && !(t === r && r === b && b === l)) out.push(`${el.tagName.toLowerCase()}.${el.className}${pseudo ?? ""} borders ${t} ${r} ${b} ${l}`);
          }
        }
        return out;
      });
    for (const hash of ["#/table", `#/loupe/${uid}`, "#/deep", "#/deep?q=warm", `#/sheets/${sheetId}`, "#/sweep", "#/group/dusk-and-grain", "#/settings/library", "#/settings/about", "#/setup/folder"]) {
      await go(page, hash);
      await page.waitForTimeout(500);
      if (hash.startsWith("#/loupe")) await page.locator("#loupe details.about summary").click();
      if (hash.startsWith("#/sheets")) await page.locator("[data-sheet] details.received summary").click();
      found.push(...(await scan()).map((s) => `${hash}: ${s}`));
    }
    assert.deepEqual(found, []);
    await context.close();
  });

  test("the stylesheets declare no left or right border at all, so nothing can become a selection rail", () => {
    const dir = join(ROOT, "app");
    const bad = [];
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".css") && n !== "tokens.css")) {
      const css = readFileSync(join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of css.matchAll(/(?<![\w-])(border-(?:left|right|inline(?:-start|-end)?)(?:-[a-z]+)?)\s*:\s*([^;}]+)/g)) bad.push(`${f}: ${m[1]}: ${m[2].trim()}`);
      for (const m of css.matchAll(/(?<![\w-])box-shadow\s*:\s*inset\s+(-?\d+px)\s+0\s+0\s+[^;}]*/g)) if (m[1] !== "0px") bad.push(`${f}: ${m[0].trim()}`);
    }
    assert.deepEqual(bad, []);
  });

  test("Sheets: the wordmark, the day label and every item's two lines share one left edge, and the selection hangs into the gutter", async () => {
    for (const width of [1280, 390]) {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 }, hash: `#/sheets/${sheetId}` });
      await page.waitForSelector("[data-sheet] .entry");
      const heading = await textLeft(page, ".wordmark");
      const day = await textLeft(page, ".sheet-day");
      const lefts = await page.locator(".sheet-list .pick").evaluateAll((items) =>
        items.map((a) => {
          const text = (el) => {
            const r = document.createRange();
            r.selectNodeContents(el);
            return r.getClientRects()[0].left;
          };
          return { who: text(a.querySelector(".sheet-who")), task: text(a.querySelector(".sheet-task")), box: a.getBoundingClientRect().left };
        }),
      );
      assert.ok(lefts.length >= 3);
      for (const l of lefts) {
        assert.ok(Math.abs(l.who - heading) <= 1, `${width}: harness line at ${l.who}, heading at ${heading}`);
        assert.ok(Math.abs(l.task - heading) <= 1, `${width}: task at ${l.task}, heading at ${heading}`);
        assert.ok(Math.abs(l.box - (heading - 12)) <= 1, `${width}: the fill starts 12px out, at ${l.box}`);
      }
      assert.ok(Math.abs(day - heading) <= 1, `${width}: day ${day}, heading ${heading}`);
      await context.close();
    }
  });

  test("Sheets at 1280: the first day label sits on the stamp line and the first item on the task line", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheetId}` });
    await page.waitForSelector("[data-sheet] .entry");
    const stamp = await baselineOf(page, "[data-sheet] .stamp");
    const day = await baselineOf(page, ".sheet-day");
    assert.ok(Math.abs(stamp - day) <= 1, `the day label's baseline is ${day} and the stamp line's is ${stamp}`);
    const task = await baselineOf(page, "[data-sheet] .sheet-task-line");
    const first = await baselineOf(page, ".sheet-list .pick .sheet-who");
    assert.ok(Math.abs(task - first) <= 1, `the first item's first line is on ${first}, the task line on ${task}`);
    const rule = await page.locator("[data-sheet]").evaluate((e) => e.getBoundingClientRect().top);
    const nav = await page.locator(".sheet-nav").evaluate((e) => e.getBoundingClientRect().top);
    assert.ok(Math.abs(rule - nav) <= 1, "the list column starts where the sheet's rule does");
    await context.close();
  });

  test("selection is the quiet fill and ink type, the same in the Sheets list and the Settings choices, with no bar, border or shadow", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheetId}` });
    await page.waitForSelector("[data-sheet] .entry");
    const read = (e) => {
      const cs = getComputedStyle(e);
      return { bg: cs.backgroundColor, color: cs.color, radius: cs.borderRadius, shadow: cs.boxShadow, borders: ["Top", "Right", "Bottom", "Left"].map((s) => cs[`border${s}Width`]).join(" "), weight: cs.fontWeight };
    };
    const tokens = await page.evaluate(() => {
      const c = (v) => {
        const p = document.createElement("span");
        p.style.color = `var(${v})`;
        document.body.append(p);
        const r = getComputedStyle(p).color;
        p.remove();
        return r;
      };
      return { ledge: c("--ledge"), paper: c("--paper"), ink: c("--ink"), ink2: c("--ink-2") };
    });
    const sheetsSel = await page.locator(".sheet-list .pick[aria-current=page]").evaluate(read);
    const sheetsRest = await page.locator(".sheet-list .pick:not([aria-current])").first().evaluate(read);
    assert.equal(sheetsSel.bg, tokens.ledge);
    assert.equal(sheetsSel.color, tokens.ink);
    assert.equal(sheetsRest.bg, "rgba(0, 0, 0, 0)");
    assert.equal(sheetsRest.color, tokens.ink2);
    assert.equal(sheetsSel.borders, "0px 0px 0px 0px");
    assert.equal(sheetsSel.shadow, "none");
    assert.equal(sheetsSel.weight, sheetsRest.weight);
    await page.locator(".sheet-list .pick:not([aria-current])").first().hover();
    const hover = await page.locator(".sheet-list .pick:not([aria-current])").first().evaluate(read);
    assert.equal(hover.bg, tokens.paper);
    assert.equal(hover.color, tokens.ink);
    await page.mouse.move(900, 700);

    await go(page, "#/settings/about");
    await page.waitForSelector("[data-choice=seg-Theme]");
    const setSel = await page.locator("[data-choice=seg-Theme] input:checked + span").evaluate(read);
    const setRest = await page.locator("[data-choice=seg-Theme] input:not(:checked) + span").first().evaluate(read);
    for (const k of ["bg", "color", "radius", "shadow", "borders"]) assert.equal(setSel[k], sheetsSel[k], `Settings marks its choice as Sheets marks its selection: ${k}`);
    assert.equal(setRest.bg, "rgba(0, 0, 0, 0)");
    assert.notEqual(setRest.color, setSel.color);
    assert.equal(setRest.weight, setSel.weight, "choosing does not move the words");
    await context.close();
  });

  test("Settings: section names share one left edge, names another, and values a third, in both layouts", async () => {
    for (const width of [1280, 390]) {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 }, hash: "#/settings/library" });
      await page.waitForSelector(".setting");
      const lefts = (sel) =>
        page.locator(sel).evaluateAll((els) =>
          els.map((e) => {
            const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
            let n = w.nextNode();
            while (n && !n.textContent.trim()) n = w.nextNode();
            const r = document.createRange();
            r.selectNodeContents(n);
            return r.getClientRects()[0].left;
          }),
        );
      for (const [sel, least] of [[".settings-section > .ledge-name", 5], [".setting-title", 12], [".setting-value", 12]]) {
        const x = await lefts(sel);
        assert.ok(x.length >= least, `${sel}: ${x.length}`);
        assert.ok(x.every((v) => Math.abs(v - x[0]) <= 1), `${width} ${sel}: ${x}`);
      }
      await context.close();
    }
  });

  test("Settings: each value sits on its name's line, and every choice is a 40 px target", async () => {
    for (const width of [1280, 390]) {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 }, hash: "#/settings/about" });
      await page.waitForSelector("[data-choice=seg-Theme]");
      await page.waitForTimeout(300);
      const off = await page.evaluate(() => [...document.querySelectorAll("[data-section=about] .setting:not(.is-checks), [data-section=library] .setting:first-child")].map((r) => {
        const mid = (e) => (e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 2;
        return Math.abs(mid(r.querySelector(".setting-title")) - mid(r.querySelector(".setting-value")));
      }));
      assert.ok(off.length >= 5 && off.every((d) => d <= 1.5), `${width}: ${off}`);
      const heights = await page.locator(".settings-view .seg-opt input").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      assert.ok(heights.length >= 12 && heights.every((h) => h >= 40), `${width}: ${heights}`);
      await go(page, `#/sheets/${sheetId}`);
      await page.waitForSelector(".sheet-list .pick");
      const sheetHeights = await page.locator(".sheet-list .pick").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      assert.ok(sheetHeights.length >= 3 && sheetHeights.every((h) => h >= 44), `${width}: sheet items ${sheetHeights}`);
      await context.close();
    }
  });

  test("the spacing of the lists comes from the scale: padding, gaps and the day label's margins", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheetId}` });
    await page.waitForSelector("[data-sheet] .entry");
    const values = async (sel) =>
      page.locator(sel).first().evaluate((e) => {
        const cs = getComputedStyle(e);
        return ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "marginBottom", "rowGap", "columnGap"].map((p) => [p, cs[p]]).filter(([, v]) => v !== "normal").map(([p, v]) => [p, parseFloat(v)]);
      });
    const checked = [];
    for (const sel of [".sheet-list .pick", ".sheet-day", ".sheet-list ul", ".sheet-list .pick"]) for (const [p, v] of await values(sel)) checked.push([sel, p, v]);
    const bad = checked.filter(([, , v]) => !SCALE.includes(v));
    assert.deepEqual(bad, []);
    const gap = await page.evaluate(() => {
      const a = [...document.querySelectorAll(".sheet-list .pick")].map((e) => e.getBoundingClientRect());
      return a.slice(1).map((r, i) => r.top - a[i].bottom);
    });
    assert.ok(gap.length >= 2 && gap.every((g) => g === 4), `${gap}`);
    await context.close();
  });

  for (const scheme of ["light", "dark"]) {
    test(`axe is clean in ${scheme} on Sheets and Settings with a list item keyboard-focused`, async () => {
      const { page, context } = await openApp(browser, app, { colorScheme: scheme, hash: `#/sheets/${sheetId}` });
      await page.waitForSelector("[data-sheet] .entry");
      await page.locator(".sheet-list .pick:not([aria-current])").first().focus();
      const sheets = serious(await axeRun(page));
      await go(page, "#/settings/privacy");
      await page.waitForSelector("[data-section=privacy] input");
      await page.locator("[data-section=privacy] input:checked").focus();
      const settings = serious(await axeRun(page));
      assert.deepEqual({ sheets, settings }, { sheets: [], settings: [] });
      await context.close();
    });
  }
});
