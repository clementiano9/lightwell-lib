// @dr DR-22 T-05
import assert from "node:assert/strict";
import { after, before, describe, test } from "./_node.mjs";
import { go, launch, openApp, shot, startApp } from "./_harness.mjs";

describe("setup and performance", () => {
  let browser;
  before(async () => {
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
  });

  test("with 1,000 frames the table is painted in under a second", async () => {
    const app = await startApp({ frames: 1000 });
    try {
      // A busy machine (several suites at once) can slow every run; the median of five is judged, and a slow round is measured again.
      const round = async () => {
        const runs = [];
        for (let i = 0; i < 5; i++) {
          const { page, context } = await openApp(browser, app);
          await page.waitForSelector("[data-view=table] button.frame");
          await page.waitForFunction(() => performance.getEntriesByName("lw-table-painted").length > 0);
          runs.push(await page.evaluate(() => ({ painted: performance.getEntriesByName("lw-table-painted")[0].startTime, fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0 })));
          if (i === 0 && !round.shot) {
            round.shot = true;
            await shot(page, "table-1000");
          }
          await context.close();
        }
        const sorted = runs.map((r) => r.painted).sort((a, b) => a - b);
        console.log("table painted at", runs.map((r) => Math.round(r.painted)).join(", "), "ms; first contentful paint", runs.map((r) => Math.round(r.fcp)).join(", "), "ms");
        return sorted[Math.floor(sorted.length / 2)];
      };
      let median = await round();
      for (let again = 0; again < 2 && median >= 1000; again++) median = await round();
      assert.ok(median < 1000, `median table paint ${Math.round(median)} ms`);
      // a bounded page: the Table does not grow with the library
      const { page, context } = await openApp(browser, app);
      const frames = await page.locator("[data-view=table] button.frame").count();
      assert.ok(frames <= 1 + 24 + 7 * 18, `${frames} frames on the table`);
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("a first run lands on setup once, and shows the checks", async () => {
    const app = await startApp({ empty: true });
    try {
      const { page, context } = await openApp(browser, app);
      await page.waitForSelector("[data-view=setup]");
      assert.equal(await page.evaluate(() => location.hash), "#/setup");
      await page.waitForSelector("[data-doctor] .check");
      const lines = await page.locator("[data-doctor] .check").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
      for (const name of ["library", "daemon", "helper", "index"]) assert.ok(lines.some((l) => l.startsWith(name)), `${name}: ${lines.join(" | ")}`);
      assert.ok(lines.find((l) => l.startsWith("library")).includes("ok"));
      assert.ok(lines.find((l) => l.startsWith("daemon")).includes("ok"));
      await shot(page, "setup");
      await page.goto(`${app.base}/`);
      await page.waitForSelector("html[data-ready]");
      assert.equal(await page.locator("[data-view=setup]").count(), 0, "setup does not open a second time");
      assert.equal(await page.locator("[data-view=table]").count(), 1);
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("a library that already has frames never opens setup by itself", async () => {
    const app = await startApp({ frames: 20 });
    try {
      const { page, context } = await openApp(browser, app);
      assert.equal(await page.locator("[data-view=setup]").count(), 0);
      assert.equal(await page.locator("[data-view=table]").count(), 1);
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("setup walks its steps and skipping leaves nothing behind", async () => {
    const app = await startApp({ frames: 10 });
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/setup" });
      await page.waitForSelector("[data-view=setup][data-step=folder]");
      const names = await page.locator(".rail a").evaluateAll((els) => els.map((e) => e.textContent));
      assert.deepEqual(names, ["folder", "first keep", "AI tools", "bring in", "done"]);
      assert.equal(await page.locator(".rail").innerText().then((t) => /\d/.test(t)), false, "step names carry no numbers");
      await page.locator("[data-act=next]").click();
      await page.waitForSelector("[data-step=first-keep]");
      await page.locator(".rail a", { hasText: "done" }).click();
      await page.waitForSelector("[data-step=done]");
      assert.match(await page.locator("[data-view=setup]").innerText(), /The table is set\./);
      assert.match(await page.locator("[data-view=setup]").innerText(), /taste doctor/);
      await page.locator("[data-act=to-table]").click();
      await page.waitForSelector("[data-view=table]:not([hidden])");
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("settings: each section says something true, and the checks run again on request", async () => {
    const app = await startApp({ frames: 10 });
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/settings" });
      await page.waitForSelector("[data-view=settings] .setting");
      const sections = await page.locator(".settings-nav a").evaluateAll((els) => els.map((e) => e.textContent));
      assert.deepEqual(sections, ["Library", "Privacy", "Capture", "AI tools", "Sweep", "About"]);
      assert.match(await page.locator("[data-path]").first().innerText(), /lib$/);
      await go(page, "#/settings/privacy");
      await page.waitForSelector("[data-section=privacy]");
      assert.match(await page.locator(".settings-body").innerText(), /Everything is processed on this Mac\./);
      await go(page, "#/settings/about");
      await page.waitForSelector("[data-act=run-checks]");
      await page.locator("[data-act=run-checks]").click();
      await page.waitForFunction(() => document.querySelector("[data-doctor] .check"));
      assert.match(await page.locator("[data-doctor]").innerText(), /library/);
      await shot(page, "settings");
      await context.close();
    } finally {
      await app.stop();
    }
  });
});
