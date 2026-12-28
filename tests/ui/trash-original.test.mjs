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
    const choice = (v) => box.locator(`input[value=${v}]`);
    assert.equal(await choice("stay").isChecked(), true);
    assert.equal(await box.locator(".setting-after").innerText(), "If you choose the Trash, files added from Finder or the menu bar go there once copied.", "said before it is chosen");
    await choice("trash").check();
    await page.waitForFunction(() => /^Files added/.test(document.querySelector('[data-setting="trash-original"] .setting-after')?.textContent ?? ""));
    assert.equal(await box.locator(".setting-after").innerText(), "Files added from Finder or the menu bar go to the Trash once copied.");
    if (process.env.LW_SHOT) await page.screenshot({ path: process.env.LW_SHOT });
    assert.deepEqual(serious(await axeRun(page)), []);
    await page.reload();
    await box.waitFor();
    assert.equal(await choice("trash").isChecked(), true);
    await context.close();
  });
});
