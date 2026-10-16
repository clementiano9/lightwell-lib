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

  test("Sheets: the heading, the day label and every item's two lines share one left edge, and the selection hangs into the gutter", async () => {
    for (const width of [1280, 390]) {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 }, hash: `#/sheets/${sheetId}` });
      await page.waitForSelector("[data-sheet] .entry");
      const heading = await textLeft(page, ".sheets-view .page-title");
      const sub = await textLeft(page, ".sheets-view .page-sub");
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
      assert.ok(Math.abs(day - heading) <= 1 && Math.abs(sub - heading) <= 1, `${width}: day ${day}, sub ${sub}, heading ${heading}`);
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

  test("selection is the quiet fill and ink type, the same on Sheets and Settings, with no bar, border or shadow", async () => {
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

    await go(page, "#/settings/library");
    await page.waitForSelector(".settings-nav .pick");
    const setSel = await page.locator(".settings-nav .pick[aria-current=page]").evaluate(read);
    const setRest = await page.locator(".settings-nav .pick:not([aria-current])").first().evaluate(read);
    assert.deepEqual(setSel, sheetsSel, "Settings marks its selection exactly as Sheets does");
    assert.deepEqual(setRest, sheetsRest);
    await page.locator(".settings-nav .pick:not([aria-current])").first().hover();
    assert.deepEqual(await page.locator(".settings-nav .pick:not([aria-current])").first().evaluate(read), hover);
    await context.close();
  });

  test("Settings: the title and the navigation share one left edge, in the wide and the narrow layout", async () => {
    for (const width of [1280, 390]) {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 }, hash: "#/settings/library" });
      await page.waitForSelector(".settings-nav .pick");
      const title = await textLeft(page, ".settings-view .page-title");
      const items = await page.locator(".settings-nav .pick").evaluateAll((els) =>
        els.map((a) => {
          const r = document.createRange();
          r.selectNodeContents(a);
          return r.getClientRects()[0].left;
        }),
      );
      assert.ok(Math.abs(items[0] - title) <= 1, `${width}: first item ${items[0]}, title ${title}`);
      if (width === 1280) for (const x of items) assert.ok(Math.abs(x - title) <= 1, `${width}: ${x} vs ${title}`);
      await context.close();
    }
  });

  test("Settings: the first nav item's text is on the first body line, and every list item is a 44 px target at 1280 and 390", async () => {
    for (const width of [1280, 390]) {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 }, hash: "#/settings/library" });
      await page.waitForSelector(".settings-body .setting");
      await page.waitForTimeout(300);
      if (width === 1280) {
        const body = await baselineOf(page, ".settings-body .setting p");
        const nav = await baselineOf(page, ".settings-nav .pick");
        assert.ok(Math.abs(body - nav) <= 1, `first nav baseline ${nav}, first body line ${body}`);
      }
      const heights = await page.locator(".settings-nav .pick").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      assert.ok(heights.length === 6 && heights.every((h) => h >= 44), `${width}: settings items ${heights}`);
      await go(page, `#/sheets/${sheetId}`);
      await page.waitForSelector(".sheet-list .pick");
      const sheetHeights = await page.locator(".sheet-list .pick").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      assert.ok(sheetHeights.length >= 3 && sheetHeights.every((h) => h >= 44), `${width}: sheet items ${sheetHeights}`);
      await context.close();
    }
  });

  test("Sheets: the heading sits 4 px above its sub line, from the scale", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheetId}` });
    await page.waitForSelector("[data-sheet] .entry");
    const gap = await page.evaluate(() => document.querySelector(".sheets-view .page-sub").getBoundingClientRect().top - document.querySelector(".sheets-view .page-title").getBoundingClientRect().bottom);
    assert.equal(gap, 4);
    await context.close();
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
    await go(page, "#/settings/library");
    await page.waitForSelector(".settings-nav .pick");
    const rows = await page.evaluate(() => {
      const a = [...document.querySelectorAll(".settings-nav .pick")].map((e) => e.getBoundingClientRect());
      return a.slice(1).map((r, i) => r.top - a[i].bottom);
    });
    assert.ok(rows.every((g) => g === 4), `${rows}`);
    await context.close();
  });

  for (const scheme of ["light", "dark"]) {
    test(`axe is clean in ${scheme} on Sheets and Settings with a list item keyboard-focused`, async () => {
      const { page, context } = await openApp(browser, app, { colorScheme: scheme, hash: `#/sheets/${sheetId}` });
      await page.waitForSelector("[data-sheet] .entry");
      await page.locator(".sheet-list .pick:not([aria-current])").first().focus();
      const sheets = serious(await axeRun(page));
      await go(page, "#/settings/privacy");
      await page.waitForSelector(".settings-nav .pick");
      await page.locator(".settings-nav .pick").nth(2).focus();
      const settings = serious(await axeRun(page));
      assert.deepEqual({ sheets, settings }, { sheets: [], settings: [] });
      await context.close();
    });
  }
});
