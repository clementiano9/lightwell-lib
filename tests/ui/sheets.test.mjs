// @dr DR-30 DR-33 DR-34
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "./_node.mjs";
import { launch, openApp, shot, startApp } from "./_harness.mjs";

const until = async (fn, ms = 2000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return false;
};

describe("sheets", () => {
  let browser;
  let app;
  let sheet;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 80 });
    const made = app.cli("digest", "--for", "warm poster", "--save", "--json");
    assert.equal(made.status, 0, made.stderr);
    sheet = JSON.parse(made.stdout);
    assert.ok(sheet.sheet_id, made.stdout);
    app.cli("digest", "--for", "quiet settings screen", "--save", "--harness", "cursor");
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  const openReceived = async (page) => {
    const box = page.locator("[data-sheet] details.received");
    if (!(await box.evaluate((e) => e.open))) await box.locator("summary").click();
    await page.waitForFunction(() => document.querySelector("[data-sheet] details.received")?.open);
  };

  const file = () => {
    const id = sheet.sheet_id;
    const rel = id.slice(2, 6) + "-" + id.slice(6, 8);
    return readFileSync(`${app.home}/sheets/${rel}/${id}.md`, "utf8");
  };

  test("the sheet shows its stamp line exactly as the harness saw it", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] [data-stamp]");
    const stamp = (await page.locator(`[data-sheet="${sheet.sheet_id}"] [data-stamp]`).innerText()).trim();
    assert.match(stamp, /^Lightwell: \d+ references?, run `taste why`$/);
    const body = file();
    assert.ok(body.includes(`\n${stamp}\n`) || body.startsWith(stamp) || body.includes(stamp), "the saved sheet carries the same line");
    await shot(page, "sheets");
    await context.close();
  });

  const counts = (uid) => {
    const m = /^feedback: \{used: (\d+), not_this: (\d+),/m.exec(app.frameText(uid));
    return m ? [Number(m[1]), Number(m[2])] : [0, 0];
  };

  test("used writes into the frame file, and the other verdict moves it", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    const entry = page.locator("[data-sheet] .entry").first();
    const uid = await entry.locator("button.frame").getAttribute("data-frame");
    const [u0, n0] = counts(uid);
    await entry.locator("[data-feedback=used]").click();
    assert.ok(await until(() => counts(uid)[0] === u0 + 1), app.frameText(uid).split("\n").find((l) => l.startsWith("feedback")));
    await page.waitForFunction(() => document.querySelector("[data-sheet] .entry [data-feedback=used]").getAttribute("aria-pressed") === "true");
    await entry.locator("[data-feedback=not_this]").click();
    assert.ok(await until(() => counts(uid)[0] === u0 && counts(uid)[1] === n0 + 1));
    await page.waitForFunction(() => document.querySelector("[data-sheet] .entry [data-feedback=used]").getAttribute("aria-pressed") === "false");
    await context.close();
  });

  test("U and N mark the focused frame", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    const entry = page.locator("[data-sheet] .entry").nth(1);
    const uid = await entry.locator("button.frame").getAttribute("data-frame");
    const [u0] = counts(uid);
    await entry.locator("button.frame").focus();
    await page.keyboard.press("u");
    assert.ok(await until(() => counts(uid)[0] === u0 + 1));
    await context.close();
  });

  test("the style guide footer renders", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    await openReceived(page);
    const patch = page.locator("[data-sheet] [data-patch]");
    assert.equal(await patch.count(), 1);
    assert.match(await patch.innerText(), /style guide/);
    assert.match(await patch.innerText(), /palette/);
    await context.close();
  });

  test("sheets are listed by day, newest first, and the list switches the sheet", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/sheets" });
    await page.waitForSelector("[data-sheet]");
    const links = page.locator("[data-sheet-link]");
    assert.equal(await links.count(), 2);
    assert.equal(await page.locator(".sheet-day").first().innerText(), "today");
    const second = await links.nth(1).getAttribute("data-sheet-link");
    await links.nth(1).click();
    await page.waitForSelector(`[data-sheet="${second}"]`);
    assert.equal(await page.locator("[data-sheet-link][aria-current=page]").getAttribute("data-sheet-link"), second);
    await context.close();
  });

  test("what the model received is on the page, whole", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    await openReceived(page);
    const shown = (await page.locator("[data-sheet] .terminal").innerText()).trim();
    const raw = file();
    assert.equal(shown, raw.slice(raw.indexOf("\n---\n", 4) + 5).trim());
    assert.match(shown, /^Lightwell: /);
    await context.close();
  });

  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    test(`the text the model received wraps inside its column at ${viewport.width} px`, async () => {
      const { page, context } = await openApp(browser, app, { viewport, hash: `#/sheets/${sheet.sheet_id}` });
      await page.waitForSelector("[data-sheet] .entry");
      await openReceived(page);
      const m = await page.locator("[data-sheet] .terminal").evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth, parent: e.parentElement.getBoundingClientRect().width, own: e.getBoundingClientRect().width }));
      assert.ok(m.scroll <= m.client + 1, `scrolls sideways: ${JSON.stringify(m)}`);
      assert.ok(m.own <= m.parent + 1, `wider than the column: ${JSON.stringify(m)}`);
      await context.close();
    });
  }

  test("swatches carry no hex text; the hex shows on hover or focus and in the text the model received", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    await openReceived(page);
    const entry = page.locator("[data-sheet] .entry").first();
    const row = entry.locator(".chips");
    assert.ok((await row.locator(".chip-sw").count()) >= 3);
    const seen = (await entry.locator(".entry-text > *").allInnerTexts()).join(" ");
    assert.doesNotMatch(seen, /\b[0-9a-f]{6}\b/i, "no hex string in the entry text");
    const hx = row.locator(".hx");
    assert.equal(await hx.isVisible(), false);
    await row.hover();
    assert.equal(await hx.isVisible(), true);
    assert.match(await hx.innerText(), /\b[0-9a-f]{6}\b/);
    await page.mouse.move(5, 5);
    assert.equal(await hx.isVisible(), false);
    await row.focus();
    assert.equal(await hx.isVisible(), true);
    assert.match(await row.getAttribute("aria-label"), /^Palette: [0-9a-f]{6}/);
    const patchRow = page.locator("[data-patch] .chips");
    assert.equal(await patchRow.count(), 1);
    assert.doesNotMatch(await page.locator("[data-patch]").innerText(), /\b[0-9a-f]{6}\b/i);
    const hexes = (await patchRow.getAttribute("aria-label")).replace("Palette: ", "").split(", ");
    const text = await page.locator("[data-sheet] .terminal").innerText();
    for (const x of hexes) assert.ok(text.toLowerCase().includes(x), `${x} is in the model text`);
    await context.close();
  });

  test("a sheet reads task first: the stamp, the task in the title role, one quiet meta line, then the entries", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    const box = (sel) => page.locator(`[data-sheet] ${sel}`).first().evaluate((e) => {
      const cs = getComputedStyle(e);
      return { top: Math.round(e.getBoundingClientRect().top), size: parseFloat(cs.fontSize), line: parseFloat(cs.lineHeight), weight: cs.fontWeight, family: cs.fontFamily, text: e.innerText.trim() };
    });
    const stamp = await box("[data-stamp]");
    const task = await box(".sheet-task-line");
    const meta = await box(".sheet-meta");
    const first = await box(".entry");
    assert.ok(stamp.top < task.top && task.top < meta.top && meta.top < first.top, JSON.stringify([stamp.top, task.top, meta.top, first.top]));
    assert.deepEqual([task.size, task.line, task.weight], [26, 32, "400"], "the task is the title role, not display (40/44) and not a size of its own");
    assert.match(task.family, /Newsreader/);
    assert.ok(stamp.size <= 13 && meta.size <= 13, "stamp and meta stay small");
    assert.match(meta.text, /^[a-z][\w ]* · \d{1,2} \w{3}( \d{4})? \d\d:\d\d$/);
    await context.close();
  });

  test("an entry leads with its picture, then a heading, a quiet type and mood line, and the why as a sentence", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    const entries = page.locator("[data-sheet] .entry");
    const n = await entries.count();
    assert.ok(n >= 3);
    const longEdges = [];
    for (let i = 0; i < n; i++) {
      const entry = entries.nth(i);
      const title = await entry.locator(".entry-title b").evaluate((e) => ({ size: parseFloat(getComputedStyle(e).fontSize), line: parseFloat(getComputedStyle(e).lineHeight), weight: getComputedStyle(e).fontWeight, text: e.innerText }));
      assert.deepEqual([title.size, title.line, title.weight], [17, 26, "600"], "the heading role");
      const kind = await entry.locator(".entry-kind").innerText();
      assert.match(kind, /^[a-z]+( · [a-z ]+)*$/, kind);
      const why = (await entry.locator(".why-line").innerText()).trim();
      assert.match(why, /^[A-Z].*\.$/, why);
      assert.doesNotMatch(why, /words:|owner note|palette near/);
      assert.equal(await entry.locator(".entry-text > *").count() <= 4, true);
      const rect = await entry.locator("button.frame").evaluate((e) => {
        const r = e.getBoundingClientRect();
        return { w: r.width, h: r.height };
      });
      longEdges.push(Math.max(rect.w, rect.h));
    }
    assert.ok(longEdges.every((e) => e >= 120), `long edges ${longEdges}`);
    assert.ok(longEdges[0] > Math.max(...longEdges.slice(1)) * 1.1 || longEdges[0] >= 160, `entry 1 leads: ${longEdges}`);
    await context.close();
  });

  test("used and not this are the only actions on the right; copy path is not in that column", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    const entries = page.locator("[data-sheet] .entry");
    for (let i = 0; i < (await entries.count()); i++) {
      const side = await entries.nth(i).locator(".entry-side").evaluate((e) => ({ buttons: [...e.querySelectorAll("button, a")].map((b) => b.dataset.feedback ?? b.textContent.trim()), text: e.innerText.trim() }));
      assert.deepEqual(side.buttons, ["used", "not_this"]);
      assert.doesNotMatch(side.text, /copy path/);
    }
    const entry = entries.first();
    const geo = await entry.evaluate((e) => {
      const r = (sel) => e.querySelector(sel).getBoundingClientRect();
      return { textLeft: r(".entry-text").left, usedLeft: r("[data-feedback=used]").left, notRight: r("[data-feedback=not_this]").right, entryRight: e.getBoundingClientRect().right, text: e.innerText };
    });
    assert.ok(geo.usedLeft > geo.textLeft + 200, "toggles sit apart from the text");
    assert.ok(geo.entryRight - geo.notRight < 24, "and flush right");
    assert.doesNotMatch(geo.text, /\/frames\/|\.md/, "no long path line");
    await context.close();
  });

  test("copy path sits at the end of the quiet meta line, appears on hover or keyboard focus of the entry, and says it copied", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    const entry = page.locator("[data-sheet] .entry").nth(1);
    const link = entry.locator(".entry-kind [data-act=copy-entry-path]");
    const opacity = () => link.evaluate((e) => Number(getComputedStyle(e.closest(".entry-copy")).opacity));
    const title = (await entry.locator(".entry-title b").innerText()).trim();
    assert.equal((await link.innerText()).trim(), "copy path");
    assert.equal(await link.getAttribute("aria-label"), `copy path, ${title}`);
    assert.match(await link.getAttribute("title"), /\/frames\/.+\.md$/);
    const place = await entry.evaluate((e) => {
      const line = e.querySelector(".entry-kind");
      const a = e.querySelector("[data-act=copy-entry-path]");
      const cs = getComputedStyle(a);
      const lr = line.getBoundingClientRect();
      const ar = a.getBoundingClientRect();
      return { size: cs.fontSize, family: cs.fontFamily, sameLine: ar.top >= lr.top - 1 && ar.bottom <= lr.bottom + 1, last: line.lastElementChild.contains(a), after: line.firstChild.textContent.length > 0 };
    });
    assert.deepEqual([place.size, place.sameLine, place.last, place.after], ["12px", true, true, true], "meta role, on the same line, after the type and mood");
    assert.match(place.family, /Commissioner/);

    assert.equal(await opacity(), 0, "hidden at rest");
    await page.mouse.move(5, 5);
    await entry.hover();
    await page.waitForFunction(() => document.querySelectorAll("[data-sheet] .entry")[1].querySelector(".entry-copy") && Number(getComputedStyle(document.querySelectorAll("[data-sheet] .entry")[1].querySelector(".entry-copy")).opacity) === 1);
    assert.equal(await opacity(), 1, "shown while the entry is hovered");
    const others = await page.locator("[data-sheet] .entry").evaluateAll((els) => els.filter((_, i) => i !== 1).map((e) => Number(getComputedStyle(e.querySelector(".entry-copy")).opacity)));
    assert.ok(others.every((o) => o === 0), `only the hovered entry shows it: ${others}`);
    await page.mouse.move(2, 2);
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelectorAll("[data-sheet] .entry")[1].querySelector(".entry-copy")).opacity) === 0);

    // a mouse click leaves focus on the button, which is not keyboard focus, so the link goes when the pointer does
    await entry.locator("[data-feedback=used]").click();
    await page.mouse.move(2, 2);
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelectorAll("[data-sheet] .entry")[1].querySelector(".entry-copy")).opacity) === 0);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.feedback), "used");

    // keyboard: the picture takes focus, the entry shows the link, one Tab reaches it, Enter copies and says so
    await entry.locator("button.frame").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelectorAll("[data-sheet] .entry")[1].querySelector(".entry-copy")).opacity) === 1);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.act), "copy-entry-path");
    assert.equal(await opacity(), 1);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector("#quiet")?.innerText.trim() === "Copied the file path.");
    for (let i = 0; i < 3 && (await page.evaluate(() => document.activeElement.dataset.feedback)) !== "used"; i++) await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.feedback), "used", "then on to used and not this");
    await context.close();
  });

  test("on touch there is no hover, so the entry carries no copy path and the Loupe keeps it", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(app.authUrl);
    await page.waitForSelector("html[data-ready]");
    await page.evaluate((h) => (location.hash = h), `#/sheets/${sheet.sheet_id}`);
    await page.waitForSelector("[data-sheet] .entry");
    assert.equal(await page.evaluate(() => matchMedia("(hover: none)").matches), true);
    const shown = await page.locator("[data-sheet] .entry-copy").evaluateAll((els) => els.map((e) => getComputedStyle(e).display));
    assert.ok(shown.length >= 3 && shown.every((d) => d === "none"), `display ${shown}`);
    const uid = await page.locator("[data-sheet] .entry button.frame").first().getAttribute("data-frame");
    await page.evaluate((h) => (location.hash = h), `#/loupe/${uid}`);
    await page.waitForSelector("#loupe details.about summary");
    await page.locator("#loupe details.about summary").click();
    assert.equal(await page.locator("#loupe [data-act=copy-path]").isVisible(), true);
    await context.close();
  });

  test("the style guide, the exact text and the copy tools fold into one closed 'what the model received'", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    assert.equal(await page.locator("[data-sheet] details").count(), 1);
    const box = page.locator("[data-sheet] details.received");
    assert.equal(await box.evaluate((e) => e.open), false);
    assert.equal((await box.locator("summary").innerText()).trim(), "what the model received");
    assert.equal(await page.locator("[data-sheet] .terminal").isVisible(), false);
    assert.equal(await page.locator("[data-sheet] [data-patch]").isVisible(), false);
    const after = await page.evaluate(() => {
      const d = document.querySelector("[data-sheet] details.received");
      return d.compareDocumentPosition(document.querySelector("[data-sheet] .entries")) & Node.DOCUMENT_POSITION_PRECEDING;
    });
    assert.ok(after, "it comes after the entries");
    await box.locator("summary").focus();
    await page.keyboard.press("Enter");
    assert.equal(await box.evaluate((e) => e.open), true);
    assert.equal(await page.locator("[data-sheet] .terminal").isVisible(), true);
    assert.equal(await page.locator("[data-sheet] [data-patch]").isVisible(), true);
    assert.equal(await page.locator("[data-sheet] [data-act=copy-text]").isVisible(), true);
    await page.keyboard.press("Space");
    assert.equal(await box.evaluate((e) => e.open), false);
    await context.close();
  });

  test("the sheet on show is clearly marked in the list, with harness, time and task", async () => {
    const { page, context } = await openApp(browser, app, { hash: `#/sheets/${sheet.sheet_id}` });
    await page.waitForSelector("[data-sheet] .entry");
    const marked = page.locator(`[data-sheet-link][aria-current=page]`);
    assert.equal(await marked.count(), 1);
    assert.equal(await marked.getAttribute("data-sheet-link"), sheet.sheet_id);
    const read = (e) => ({ sides: ["Top", "Right", "Bottom", "Left"].map((s) => getComputedStyle(e)[`border${s}Width`]), shadow: getComputedStyle(e).boxShadow, bg: getComputedStyle(e).backgroundColor, ink: getComputedStyle(e).color, weight: getComputedStyle(e.querySelector(".sheet-who")).fontWeight, text: e.innerText });
    const look = await marked.evaluate(read);
    const other = await page.locator("[data-sheet-link]:not([aria-current])").first().evaluate(read);
    assert.deepEqual(look.sides, ["0px", "0px", "0px", "0px"], "no border on any side, so no bar or rail");
    assert.equal(look.shadow, "none");
    assert.notEqual(look.bg, other.bg, "a quiet fill");
    assert.notEqual(look.ink, other.ink, "ink type");
    assert.equal(look.weight, other.weight, "weight belongs to the role, so the mark is the fill and the ink");
    assert.match(look.text, /\d\d:\d\d/);
    assert.match(look.text, /warm poster|poster/i);
    await context.close();
  });

  test("no sheets yet: the owner says so", async () => {
    const empty = await startApp({ frames: 5 });
    try {
      const { page, context } = await openApp(browser, empty, { hash: "#/sheets" });
      await page.waitForSelector("[data-view=sheets]");
      assert.match(await page.locator("[data-view=sheets]").innerText(), /No AI has asked yet\. When one starts design work, what I handed it shows up here\./);
      await context.close();
    } finally {
      await empty.stop();
    }
  });
});
