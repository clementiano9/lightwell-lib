// @dr DR-21
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "./_node.mjs";
import { launch, openApp, shot, startApp } from "./_harness.mjs";

const until = async (fn, ms = 2500) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return false;
};

describe("sweep", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
  });
  // each test gets its own library: a sweep answers once a day
  const fresh = async () => startApp({ frames: 60 });

  test("at most ten cards, keep is the rest state, and doing nothing loses nothing", async () => {
    app = await fresh();
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
      await page.waitForSelector("[data-sweep-card]");
      const n = await page.locator("[data-sweep-card]").count();
      assert.ok(n >= 1 && n <= 10, `cards: ${n}`);
      assert.equal(await page.locator("[data-sweep-card][data-choice=keep]").count(), n);
      assert.equal(await page.locator("[data-sweep-card] [aria-pressed=true]").count(), 0);
      assert.match(await page.locator("[data-view=sweep]").innerText(), /Anything I don't touch stays\./);
      await shot(page, "sweep");
      const before = (await app.api("GET", "/api/clips?limit=100")).json.items.length;
      await page.locator("[data-act=sweep-done]").click();
      await page.waitForSelector("[data-edit]");
      const after = (await app.api("GET", "/api/clips?limit=100")).json.items.length;
      assert.equal(after, before);
      assert.equal(await page.locator("[data-edit] button.frame").count(), n);
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("every card frame has a picture size: 260 px tall for portrait and square, never collapsed", async () => {
    app = await fresh();
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
      await page.waitForSelector("[data-sweep-card]");
      await page.waitForFunction(() => [...document.querySelectorAll("[data-sweep-card] img")].every((i) => i.complete));
      const rects = await page.$$eval("[data-sweep-card] button.frame", (els) =>
        els.map((b) => {
          const r = b.getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height), ar: Number(getComputedStyle(b).getPropertyValue("--ar")) };
        }),
      );
      assert.ok(rects.length >= 1);
      for (const r of rects) {
        assert.ok(r.w > 0 && r.h > 0, `a card frame collapsed: ${JSON.stringify(r)}`);
        assert.ok(r.h <= 260, `taller than the card: ${JSON.stringify(r)}`);
      }
      const upright = rects.filter((r) => r.ar <= 0.8); // these fit their column at full height
      assert.ok(upright.length >= 1, "the demo library has upright frames");
      for (const r of upright) assert.equal(r.h, 260, JSON.stringify(r));
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("keep writes sweep.decision: keep to the file", async () => {
    app = await fresh();
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
      await page.waitForSelector("[data-sweep-card]");
      const uid = await page.locator("[data-sweep-card]").first().getAttribute("data-sweep-card");
      await page.locator("[data-act=sweep-done]").click();
      await page.waitForSelector("[data-edit]");
      assert.ok(await until(() => /^sweep: \{last: .*, decision: keep\}$/m.test(app.frameText(uid))), app.frameText(uid).split("\n").find((l) => l.startsWith("sweep")));
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("let go moves the frame and its assets to let-go, and undo within ten seconds restores them", async () => {
    app = await fresh();
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
      await page.waitForSelector("[data-sweep-card]");
      const card = page.locator("[data-sweep-card]").first();
      const uid = await card.getAttribute("data-sweep-card");
      const id = (await app.api("GET", `/api/clips/${uid}`)).json.id;
      await card.locator("[data-sweep=let_go]").click();
      assert.equal(await card.locator(".gone-word").innerText(), "let go", "said on the print");
      await page.locator("[data-act=sweep-done]").click();
      await page.waitForSelector("[data-edit]");
      assert.ok(await until(() => existsSync(join(app.home, "let-go", id, `${id}.md`))), "frame file is in let-go");
      assert.ok(existsSync(join(app.home, "let-go", id, "assets")), "assets moved with it");
      assert.equal(existsSync(join(app.home, "frames", `${id}.md`)), false);
      assert.match(await page.locator("#quiet").innerText(), /let go\. moved to .*let-go, not deleted\./);
      await page.locator("#quiet button").click();
      assert.ok(await until(() => existsSync(join(app.home, "frames", `${id}.md`))), "undo restores the file");
      assert.equal(existsSync(join(app.home, "let-go", id, `${id}.md`)), false);
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("regroup opens the group picker, and the group is written to the frame", async () => {
    app = await fresh();
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
      await page.waitForSelector("[data-sweep-card]");
      const card = page.locator("[data-sweep-card]").first();
      const uid = await card.getAttribute("data-sweep-card");
      assert.equal(await card.locator("[data-regroup-picker]").isVisible(), false);
      await card.locator("[data-sweep=regroup]").click();
      assert.equal(await card.locator("[data-regroup-picker]").isVisible(), true);
      // done with nothing picked asks for a group instead of guessing
      await page.locator("[data-act=sweep-done]").click();
      await page.waitForFunction(() => /Pick a group/.test(document.querySelector("#quiet")?.textContent ?? ""));
      await card.locator("[data-regroup-picker] input").fill("dusk and grain");
      await page.locator("[data-act=sweep-done]").click();
      await page.waitForSelector("[data-edit]");
      assert.ok(await until(() => /^strips: \[.*dusk-and-grain.*\]$/m.test(app.frameText(uid))), app.frameText(uid).split("\n").find((l) => l.startsWith("strips")));
      assert.match(app.frameText(uid), /decision: regroup/);
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("K, L and R choose for the focused card", async () => {
    app = await fresh();
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
      await page.waitForSelector("[data-sweep-card]");
      const card = page.locator("[data-sweep-card]").nth(1);
      await card.locator("button.frame").focus();
      await page.keyboard.press("l");
      assert.equal(await card.getAttribute("data-choice"), "let_go");
      await card.locator("button.frame").focus();
      await page.keyboard.press("k");
      assert.equal(await card.getAttribute("data-choice"), "keep");
      await card.locator("button.frame").focus();
      await page.keyboard.press("r");
      assert.equal(await card.getAttribute("data-choice"), "regroup");
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("this week's edit can be undone for the frames let go", async () => {
    app = await fresh();
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
      await page.waitForSelector("[data-sweep-card]");
      const card = page.locator("[data-sweep-card]").first();
      const uid = await card.getAttribute("data-sweep-card");
      const id = (await app.api("GET", `/api/clips/${uid}`)).json.id;
      await card.locator("[data-sweep=let_go]").click();
      await page.locator("[data-act=sweep-done]").click();
      await page.waitForSelector("[data-edit]");
      assert.ok(await until(() => existsSync(join(app.home, "let-go", id, `${id}.md`))));
      await page.locator("[data-act=undo-sweep]").click();
      assert.ok(await until(() => existsSync(join(app.home, "frames", `${id}.md`))));
      await context.close();
    } finally {
      await app.stop();
    }
  });

  test("nothing to sweep: the owner says so", async () => {
    app = await startApp({ empty: true });
    try {
      const { page, context } = await openApp(browser, app, { hash: "#/sweep" });
      await page.waitForSelector("[data-view=sweep]");
      assert.match(await page.locator("[data-view=sweep]").innerText(), /Nothing to sweep this week\./);
      assert.equal(await page.locator("[data-sweep-card]").count(), 0);
      await context.close();
    } finally {
      await app.stop();
    }
  });
});
