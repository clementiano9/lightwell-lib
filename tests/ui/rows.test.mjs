// Group rows scroll sideways: every loaded print is reachable, the page itself never moves sideways, and a row keeps its place.
import assert from "node:assert/strict";
import { after, before, describe, test } from "./_node.mjs";
import { go, launch, openApp, startApp } from "./_harness.mjs";
import { fillReal } from "../../scripts/m8/library-real.mjs";

const ROW = "#base [data-ledge=pinned] .wall.row";
const SIZES = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];

const uidsOf = (row) => row.locator("button.frame").evaluateAll((els) => els.map((e) => e.dataset.frame));
const whole = (row, uid) => row.evaluate((ul, u) => {
  const a = ul.getBoundingClientRect();
  const b = ul.querySelector(`[data-frame="${u}"]`).getBoundingClientRect();
  return b.left >= Math.max(0, a.left) - 1 && b.right <= Math.min(innerWidth, a.right) + 1;
}, uid);
const still = (page, sel = "#base") => page.locator(sel).evaluate((e) => e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= innerWidth);

for (const viewport of SIZES) {
  describe(`rows at ${viewport.width}`, () => {
    let browser;
    let app;
    let slugs;
    before(async () => {
      browser = await launch();
      let dirs;
      app = await startApp({ empty: true, extra: (d) => (dirs = d) });
      await fillReal(dirs, { fresh: 2 });
      // The offer is made once a day; pinned groups stay for every window of this file.
      const first = await openApp(browser, app, { viewport });
      await first.page.locator("[data-ledge=offered]").nth(1).waitFor();
      slugs = await first.page.locator("[data-ledge=offered]").evaluateAll((els) => els.map((e) => e.dataset.strip));
      for (const s of slugs) await app.api("PATCH", `/api/strips/${s}`, { pinned: true });
      const other = (await app.api("GET", "/api/clips?limit=60")).json.items.map((f) => f.uid);
      for (const u of other.slice(20, 50)) await app.api("PATCH", `/api/clips/${u}`, { strips_add: ["kept for later"] });
      await first.context.close();
    });
    after(async () => {
      await browser?.close();
      await app?.stop();
    });

    test("a row holds at least 18, its last print shown is cut by the edge, and the wheel reaches the last one", async () => {
      const { page, context } = await openApp(browser, app, { viewport });
      await page.locator(ROW).nth(1).waitFor();
      for (const i of [0, 1]) {
        const row = page.locator(ROW).nth(i);
        const uids = await uidsOf(row);
        assert.ok(uids.length >= 18, `${uids.length} in the row`);
        assert.equal(await row.locator("li").evaluateAll((l) => l.every((e) => getComputedStyle(e).display !== "none")), true);
        const cut = await row.evaluate((ul) => {
          const right = Math.min(innerWidth, ul.getBoundingClientRect().right);
          return [...ul.children].map((li) => li.getBoundingClientRect()).filter((r) => r.left < right - 15 && r.right > right + 4).length;
        });
        assert.ok(cut >= 1, "a print crosses the edge, so the row says it goes on");
        await row.scrollIntoViewIfNeeded();
        await row.hover({ position: { x: 60, y: 60 } });
        for (let k = 0; k < 40 && !(await whole(row, uids.at(-1))); k++) {
          await page.mouse.wheel(600, 0);
          await page.waitForTimeout(40);
        }
        assert.equal(await whole(row, uids.at(-1)), true, "the last print is wholly in view");
      }
      assert.equal(await still(page), true, "the page does not scroll sideways");
      await context.close();
    });

    test("the arrow keys reach every print and bring each into view", async () => {
      const { page, context } = await openApp(browser, app, { viewport });
      await page.locator(ROW).nth(1).waitFor();
      for (const i of [0, 1]) {
        const row = page.locator(ROW).nth(i);
        const uids = await uidsOf(row);
        const lanes = [...new Set(await row.locator("li").evaluateAll((l) => l.map((e) => e.dataset.lane)))];
        const reached = new Set();
        for (const lane of lanes) {
          await row.locator(`li[data-lane="${lane}"] button.frame`).first().focus();
          for (let k = 0; k < uids.length; k++) {
            const uid = await page.evaluate(() => document.activeElement.dataset.frame);
            if (reached.has(uid)) break;
            reached.add(uid);
            assert.equal(await whole(row, uid), true, `${k} in lane ${lane} is in view`);
            await page.keyboard.press("ArrowRight");
          }
        }
        assert.equal(reached.size, uids.length);
        await page.keyboard.press("Home");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.frame), uids[0]);
        await page.keyboard.press("End");
        assert.equal(await page.evaluate(() => document.activeElement.dataset.frame), uids.at(-1));
      }
      assert.equal(await still(page), true);
      await context.close();
    });

    test("next on the image page follows the whole row, past what was in view, and back shows that print", async () => {
      const { page, context } = await openApp(browser, app, { viewport });
      const row = page.locator(ROW).nth(1);
      await row.waitFor();
      const uids = await uidsOf(row);
      await row.locator("button.frame").first().click();
      await page.waitForFunction((u) => location.hash === `#/loupe/${u}`, uids[0]);
      for (const u of uids.slice(1)) {
        await page.waitForSelector("#loupe [data-view=loupe] [data-note]");
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction((x) => location.hash === `#/loupe/${x}`, u);
      }
      await page.locator("#loupe [data-step=next][disabled]").waitFor();
      await page.keyboard.press("Escape");
      await page.waitForFunction((u) => document.activeElement?.dataset?.frame === u, uids.at(-1));
      assert.equal(await whole(row, uids.at(-1)), true);
      await context.close();
    });

    test("a scrolled row is where it was after the image page and after another page", async () => {
      const { page, context } = await openApp(browser, app, { viewport });
      const row = page.locator(ROW).nth(1);
      await row.waitFor();
      const target = await row.evaluate((ul) => {
        ul.scrollLeft = 700;
        const right = ul.getBoundingClientRect().right;
        return [...ul.children].find((li) => li.getBoundingClientRect().left < right - 20 && li.getBoundingClientRect().right > right).firstElementChild.dataset.frame;
      });
      await page.waitForTimeout(80);
      const place = () => row.evaluate((ul) => Math.round(ul.scrollLeft));
      const was = await place();
      assert.ok(was > 100);
      await row.locator(`[data-frame="${target}"]`).evaluate((b) => b.click());
      await page.waitForSelector("#loupe [data-view=loupe]");
      await page.keyboard.press("Escape");
      await page.waitForFunction((u) => document.activeElement?.dataset?.frame === u, target);
      assert.equal(await place(), was, "coming back to the same print moves nothing");
      await go(page, "#/settings");
      await page.waitForSelector("[data-view=settings]");
      await go(page, "#/table");
      await row.waitFor();
      await page.waitForTimeout(150);
      assert.equal(await place(), was);
      await context.close();
    });

    test("a group in Deep scrolls the same way", async () => {
      const { page, context } = await openApp(browser, app, { viewport, hash: "#/deep" });
      const row = page.locator("#deep .wall.row").first();
      await row.waitFor();
      const uids = await uidsOf(row);
      assert.ok(uids.length >= 14, `${uids.length}`);
      await row.locator("button.frame").first().focus();
      await page.keyboard.press("End");
      assert.equal(await whole(row, uids.at(-1)), true);
      assert.equal(await still(page, "#deep"), true);
      await context.close();
    });
  });
}
