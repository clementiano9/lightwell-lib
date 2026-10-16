// @dr DR-17 DR-18 DR-19 DR-24
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "./_node.mjs";
import { go, launch, openApp, shot, startApp } from "./_harness.mjs";

const until = async (fn, ms = 2500) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return false;
};

describe("groups", () => {
  let browser;
  let app;
  const file = (slug) => readFileSync(join(app.home, "strips", `${slug}.md`), "utf8");
  const tableOrder = (page) => page.evaluate(() => [...document.querySelectorAll("[data-ledge=pinned]")].map((e) => e.dataset.strip));
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 80 });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  test("hover or focus on a group title shows the fixer note", async () => {
    const { page, context } = await openApp(browser, app);
    const ledge = page.locator("[data-ledge=pinned]").first();
    const fixer = ledge.locator("[data-fixer]");
    assert.match(await fixer.innerText(), /\w+/);
    assert.equal(Number(await fixer.evaluate((e) => getComputedStyle(e).opacity)), 0);
    await ledge.locator(".ledge-link").hover();
    await page.waitForTimeout(600);
    assert.equal(Number(await fixer.evaluate((e) => getComputedStyle(e).opacity)), 1);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(500);
    await ledge.locator(".ledge-link").focus();
    await page.waitForTimeout(250);
    assert.equal(Number(await fixer.evaluate((e) => getComputedStyle(e).opacity)), 1);
    await context.close();
  });

  test("editing why here, the name and the introduction writes strips/<slug>.md", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/group/quiet-cards" });
    await page.waitForSelector("[data-view=group] [data-fixer]");
    await page.locator("[data-view=group] [data-fixer]").fill("white ground, one bold word");
    await page.keyboard.press("Enter");
    assert.ok(await until(() => file("quiet-cards").includes('fixer: "white ground, one bold word"')), file("quiet-cards"));
    // more than ten words is refused where it is typed
    await page.locator("[data-view=group] [data-fixer]").fill("one two three four five six seven eight nine ten eleven");
    await page.keyboard.press("Enter");
    assert.match(await page.locator(".fixer-edit").innerText(), /ten words at most/);
    assert.ok(!file("quiet-cards").includes("eleven"));
    await page.locator("[data-view=group] [data-act=rename]").click();
    await page.locator("input.rename-title").fill("quiet white cards");
    await page.keyboard.press("Enter");
    assert.ok(await until(() => file("quiet-cards").includes('title: "quiet white cards"')));
    await page.locator("[data-view=group] [data-note]").fill("single image cards on a white ground");
    await page.locator("[data-view=group] .group-title").click();
    assert.ok(await until(() => file("quiet-cards").includes("single image cards on a white ground")));
    await shot(page, "group");
    await context.close();
  });

  test("pin sets pinned: true, and the table shows the group at the bottom at once", async () => {
    await app.api("POST", "/api/strips", { title: "late light" });
    const { page, context } = await openApp(browser, app, { hash: "#/group/late-light" });
    await page.waitForSelector("[data-view=group]");
    assert.match(file("late-light"), /^pinned: false$/m);
    await page.locator("[data-view=group] [data-act=pin]").click();
    assert.ok(await until(() => /^pinned: true$/m.test(file("late-light"))));
    await go(page, "#/table");
    await page.waitForSelector("[data-view=table]:not([hidden])");
    const order = await tableOrder(page);
    assert.equal(order[order.length - 1], "late-light");
    await context.close();
  });

  test("the move-up button changes order, and the table follows after a reload", async () => {
    const before = (await app.api("GET", "/api/strips")).json.items.filter((s) => s.pinned).sort((a, b) => a.order - b.order).map((s) => s.slug);
    const last = before[before.length - 1];
    const { page, context } = await openApp(browser, app, { hash: `#/group/${last}` });
    await page.waitForSelector("[data-view=group] [data-act=move-up]");
    await page.locator("[data-view=group] [data-act=move-up]").click();
    const want = [...before];
    [want[want.length - 2], want[want.length - 1]] = [want[want.length - 1], want[want.length - 2]];
    assert.ok(await until(async () => {
      const now = (await app.api("GET", "/api/strips")).json.items.filter((s) => s.pinned).sort((a, b) => a.order - b.order).map((s) => s.slug);
      return now.join() === want.join();
    }), `wanted ${want}`);
    await page.reload();
    await page.waitForSelector("html[data-ready]");
    await go(page, "#/table");
    await page.waitForSelector("[data-view=table]:not([hidden])");
    assert.deepEqual(await tableOrder(page), want);
    await context.close();
  });

  test("the keyboard moves a row: shift and command with the arrows", async () => {
    const { page, context } = await openApp(browser, app);
    const order = await tableOrder(page);
    await page.locator(`[data-strip="${order[1]}"] .ledge-link`).focus();
    await page.keyboard.press("Control+Shift+ArrowUp");
    await page.waitForFunction((o) => document.querySelector("[data-ledge=pinned]")?.dataset.strip === o, order[1]);
    const now = await tableOrder(page);
    assert.equal(now[0], order[1]);
    assert.equal(now[1], order[0]);
    assert.ok(await until(async () => (await app.api("GET", "/api/strips")).json.items.find((s) => s.slug === order[1]).order === 0));
    await context.close();
  });

  test("unpin takes the row off the table at once and leaves the group in deep", async () => {
    const { page, context } = await openApp(browser, app);
    const order = await tableOrder(page);
    const slug = order[order.length - 1];
    await page.locator(`[data-strip="${slug}"] .ledge-link`).focus();
    await page.locator(`[data-strip="${slug}"] button[data-act=unpin]`).click();
    await page.waitForFunction((s) => !document.querySelector(`[data-strip="${s}"]`), slug);
    assert.ok(await until(() => /^pinned: false$/m.test(file(slug))));
    assert.match(await page.locator("#quiet").innerText(), /^Unpinned\. .+ is in Deep\.$/);
    await go(page, "#/deep");
    await page.waitForSelector(`#deep [data-ledge=deep-group][data-strip="${slug}"]`);
    await context.close();
  });

  test("an eighth pin is refused with a line, not a surprise", async () => {
    for (let i = 1; i <= 6; i++) await app.api("POST", "/api/strips", { title: `extra ${i}`, pinned: true });
    const pinned = (await app.api("GET", "/api/strips")).json.items.filter((s) => s.pinned).length;
    assert.ok(pinned >= 7, `pinned ${pinned}`);
    await app.api("POST", "/api/strips", { title: "one too many" });
    const { page, context } = await openApp(browser, app, { hash: "#/group/one-too-many" });
    await page.waitForSelector("[data-view=group] [data-act=pin]");
    await page.locator("[data-view=group] [data-act=pin]").click();
    await page.waitForFunction(() => /The table holds seven\. Unpin one to make room\./.test(document.querySelector("#quiet")?.textContent ?? ""));
    assert.match(file("one-too-many"), /^pinned: false$/m);
    await go(page, "#/table");
    await page.waitForSelector("[data-view=table]:not([hidden])");
    assert.ok((await tableOrder(page)).length <= 7);
    await context.close();
  });

  test("regroup lays the whole group out and a frame can be taken out of it", async () => {
    const { page, context } = await openApp(browser, app);
    const slug = (await tableOrder(page))[0];
    await page.locator(`[data-strip="${slug}"] .ledge-link`).focus();
    await page.locator(`[data-strip="${slug}"] button[data-act=regroup]`).click();
    await page.waitForSelector(`[data-view=group][data-strip="${slug}"] .take-out`);
    const victim = page.locator("[data-group-frames] li").first();
    const uid = await victim.locator("button.frame").getAttribute("data-frame");
    assert.match(app.frameText(uid), new RegExp(`^strips: \\[.*${slug}.*\\]$`, "m"));
    await victim.locator(".take-out").click();
    assert.ok(await until(() => !new RegExp(`^strips: \\[.*${slug}.*\\]$`, "m").test(app.frameText(uid))));
    assert.match(app.frameText(uid), new RegExp(`^strips_removed: \\[.*${slug}.*\\]$`, "m"));
    await context.close();
  });

  test("rename on the table edits the title in place and keeps the file name", async () => {
    const { page, context } = await openApp(browser, app);
    const slug = (await tableOrder(page))[0];
    await page.locator(`[data-strip="${slug}"] .ledge-link`).focus();
    await page.locator(`[data-strip="${slug}"] button[data-act=rename]`).click();
    await page.locator(`[data-strip="${slug}"] input.rename`).fill("a better name");
    await page.keyboard.press("Enter");
    assert.ok(await until(() => file(slug).includes('title: "a better name"')));
    await page.waitForFunction((sl) => document.querySelector(`[data-strip="${sl}"] .ledge-link`)?.textContent === "a better name", slug);
    await context.close();
  });
});
