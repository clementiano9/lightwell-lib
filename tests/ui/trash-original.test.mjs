// @dr DR-03
import assert from "node:assert/strict";
import { after, before, describe, test } from "./_node.mjs";
import { axeRun, launch, openApp, serious, startApp } from "./_harness.mjs";

describe("Settings, Capture: move the original to the Trash", () => {
  let app;
  let browser;
  before(async () => {
    app = await startApp({ frames: 12 });
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  test("starts off, turns on, and is still on after a reload", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/settings/capture" });
    const box = page.locator('[data-setting="trash-original"]');
    await box.waitFor();
    assert.match(await box.locator(".setting-title").innerText(), /off$/);
    await box.locator(".seg-opt", { hasText: "on" }).click();
    await page.waitForFunction(() => /on$/.test(document.querySelector('[data-setting="trash-original"] .setting-title').textContent));
    if (process.env.LW_SHOT) await page.screenshot({ path: process.env.LW_SHOT });
    assert.deepEqual(serious(await axeRun(page)), []);
    await page.reload();
    await box.waitFor();
    assert.match(await box.locator(".setting-title").innerText(), /on$/);
    await context.close();
  });
});
