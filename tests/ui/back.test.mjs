// @dr DR-23
import assert from "node:assert/strict";
import { after, before, describe, test } from "./_node.mjs";
import { axeRun, go, launch, openApp, serious, startApp } from "./_harness.mjs";

// The chevron's ink: the svg box plus the sprite path's own left edge (less half the stroke), in page pixels.
const inkLeft = (page, scope) =>
  page.locator(scope).evaluate((back) => {
    const svg = back.querySelector("svg.ic");
    const r = svg.getBoundingClientRect();
    const symbol = document.querySelector("#i-back path");
    const box = symbol.getBBox();
    const scale = r.width / 20;
    return r.left + (box.x - parseFloat(getComputedStyle(svg).strokeWidth) / 2) * scale;
  });
const leftOf = (page, sel) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().left);

describe("back control", () => {
  let browser;
  let app;
  let uid;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 80 });
    await app.api("POST", "/api/strips", { title: "late light" });
    uid = (await app.api("GET", "/api/clips?limit=100")).json.items.find((f) => f.state === "fixed").uid;
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  const views = [
    ["loupe", () => `#/loupe/${uid}`, "#loupe .back", ".loupe-media"],
    ["sweep", () => "#/sweep", "[data-view=sweep] .back", "[data-view=sweep] .page-title"],
    ["group", () => "#/group/dusk-and-grain", "[data-view=group] .back", "[data-view=group] .group-head"],
    ["settings", () => "#/settings/library", "[data-view=settings] .back", "[data-view=settings] .page-title"],
    ["deep", () => "#/deep", "#deep .back", "#deep .deep-rest"],
    ["setup", () => "#/setup/ai-tools", "[data-view=setup] .back", "[data-view=setup] .setup-body > *:first-child"],
  ];

  for (const width of [1280, 390]) {
    test(`on the Loupe, the Sweep and a Group the chevron sits within 1 px of the content edge, and so do Settings, Deep and Setup, at ${width} px`, async () => {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 } });
      for (const [name, hash, back, content] of views) {
        await go(page, hash());
        await page.waitForSelector(back);
        await page.waitForTimeout(500);
        const ink = await inkLeft(page, back);
        const edge = await leftOf(page, content);
        assert.ok(Math.abs(ink - edge) <= 1, `${name}: chevron ink at ${ink.toFixed(2)}, content edge at ${edge.toFixed(2)}`);
        if (name === "sweep") {
          const right = await page.evaluate(() => {
            const r = document.createRange();
            r.selectNodeContents(document.querySelector("[data-act=sweep-done]"));
            return [r.getClientRects()[0].right, document.querySelector(".sweep-grid").getBoundingClientRect().right];
          });
          assert.ok(Math.abs(right[0] - right[1]) <= 1, `done ends at ${right[0]}, the grid at ${right[1]}`);
        }
      }
      await context.close();
    });
  }

  // Distance from the top of the scrolling layer to the Back control, and from its bottom to the block that follows its bar.
  const place = (page, back) =>
    page.locator(back).evaluate((b) => {
      const layer = b.closest("#loupe, #deep, #base");
      layer.scrollTop = 0;
      const box = b.getBoundingClientRect();
      const next = b.closest(".loupe-bar, .deep-bar, .sweep-bar, .group-bar").nextElementSibling;
      return { top: box.top - layer.getBoundingClientRect().top, gap: next.getBoundingClientRect().top - box.bottom, height: box.height };
    });

  for (const width of [1280, 390]) {
    test(`the Back control is 16 px from the top and 24 px above the next block on every view, at ${width} px`, async () => {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 } });
      const seen = {};
      for (const [name, hash, back] of views.filter(([n]) => n !== "setup")) {
        await go(page, hash());
        await page.waitForSelector(back);
        await page.waitForTimeout(500);
        seen[name] = await place(page, back);
      }
      // opened from a row of the table, the Loupe also carries the step control
      await go(page, "#/table");
      await page.waitForSelector("[data-ledge=pinned] button.frame");
      await page.locator("[data-ledge=pinned] button.frame").nth(1).click();
      await page.waitForSelector("#loupe .loupe-step");
      await page.waitForTimeout(400);
      seen["loupe with steps"] = await place(page, "#loupe .back");
      for (const [name, p] of Object.entries(seen)) {
        assert.ok(Math.abs(p.top - 16) <= 1, `${name}: ${p.top}px from the top`);
        assert.equal(Math.round(p.height), 34, `${name}: ${p.height}px high`);
        // Deep's following block carries its own top margin; on a phone the Group's actions and the Loupe's step control wrap onto a second row
        if (name === "deep" || (width === 390 && (name === "group" || name === "loupe with steps"))) continue;
        assert.ok(Math.abs(p.gap - 24) <= 1, `${name}: ${p.gap}px above the next block`);
      }
      await context.close();
    });
  }

  for (const [width, steps] of [[390, false], [390, true], [1280, false]]) {
    test(`the Loupe's kept date ends on the content edge and shares the Back row, at ${width} px ${steps ? "with" : "without"} the step control`, async () => {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 } });
      if (steps) {
        await page.locator("[data-ledge=pinned] button.frame").nth(1).click();
        await page.waitForSelector("#loupe .loupe-step");
      } else {
        await go(page, `#/loupe/${uid}`);
      }
      await page.waitForSelector("#loupe .loupe-kept");
      await page.waitForTimeout(400);
      const m = await page.evaluate(() => {
        const back = document.querySelector("#loupe .back").getBoundingClientRect();
        const kept = document.querySelector("#loupe .loupe-kept").getBoundingClientRect();
        const grid = document.querySelector("#loupe .loupe-grid").getBoundingClientRect();
        const next = grid.top - back.bottom;
        return { backCentre: back.top + back.height / 2, keptCentre: kept.top + kept.height / 2, keptRight: kept.right, edge: grid.right, gap: next, steps: Boolean(document.querySelector("#loupe .loupe-step")) };
      });
      assert.equal(m.steps, steps);
      assert.ok(Math.abs(m.keptRight - m.edge) <= 1, `the date ends at ${m.keptRight}, the content at ${m.edge}`);
      if (!(steps && width === 390)) {
        assert.ok(Math.abs(m.keptCentre - m.backCentre) <= 1, `the date is ${Math.abs(m.keptCentre - m.backCentre)}px off the Back row`);
        assert.ok(Math.abs(m.gap - 24) <= 1, `${m.gap}px between Back and the print`);
      }
      await context.close();
    });
  }

  test("every back link in the app is the one Back control: chevron-left, label type, ink-2, no box at rest", async () => {
    const { page, context } = await openApp(browser, app);
    const ink2 = await page.evaluate(() => {
      const p = document.createElement("span");
      p.style.color = "var(--ink-2)";
      document.body.append(p);
      const c = getComputedStyle(p).color;
      p.remove();
      return c;
    });
    let seen = 0;
    for (const [name, hash] of views) {
      await go(page, hash());
      await page.waitForTimeout(500);
      const found = await page.evaluate(() =>
        [...document.querySelectorAll("a, button")]
          .filter((e) => /^back\b/i.test(e.textContent.trim()) && e.getBoundingClientRect().width)
          .map((e) => {
            const cs = getComputedStyle(e);
            return {
              text: e.textContent.trim(),
              cls: e.className,
              tag: e.tagName.toLowerCase(),
              icon: e.querySelector("svg use")?.getAttribute("href"),
              borders: ["Top", "Right", "Bottom", "Left"].map((s) => cs[`border${s}Width`]).join(" "),
              bg: cs.backgroundColor,
              color: cs.color,
              size: cs.fontSize,
              weight: cs.fontWeight,
              paddingLeft: cs.paddingLeft,
            };
          }),
      );
      assert.ok(found.length >= 1, `${name} has a back link`);
      for (const b of found) {
        seen++;
        assert.match(b.text, /^back( to (the table|deep|sheets|the group|the sweep))?$/, `${name}: ${b.text}`);
        assert.equal(b.cls, "back", `${name}: ${b.text} is the Back control and nothing else`);
        assert.equal(b.icon, "#i-back");
        assert.equal(b.borders, "0px 0px 0px 0px");
        assert.equal(b.bg, "rgba(0, 0, 0, 0)");
        assert.equal(b.color, ink2);
        assert.equal(`${b.size} ${b.weight}`, "13px 500", "label type");
        assert.equal(b.paddingLeft, "0px", "nothing pushes the chevron in from the edge");
      }
    }
    assert.ok(seen >= views.length);
    await context.close();
  });

  test("the sprite chevron is Lucide's chevron-left on the 20px canvas", async () => {
    const { page, context } = await openApp(browser, app);
    const d = await page.evaluate(() => document.querySelector("#i-back path").getAttribute("d"));
    assert.equal(d, "M12.5 15l-5-5 5-5");
    assert.equal(await page.evaluate(() => document.querySelector("#i-next path").getAttribute("d")), "M7.5 15l5-5-5-5");
    await context.close();
  });

  test("hover and focus change colour and ring only: the control and its chevron do not move", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/settings/library" });
    const back = page.locator("[data-view=settings] .back");
    await back.waitFor();
    const rest = await back.evaluate((e) => ({ box: JSON.stringify(e.getBoundingClientRect()), ink: e.querySelector("svg").getBoundingClientRect().left, color: getComputedStyle(e).color, ring: getComputedStyle(e).outlineStyle }));
    assert.equal(rest.ring, "none");
    await back.hover();
    const hover = await back.evaluate((e) => ({ box: JSON.stringify(e.getBoundingClientRect()), ink: e.querySelector("svg").getBoundingClientRect().left, color: getComputedStyle(e).color, line: getComputedStyle(e).textDecorationLine, bg: getComputedStyle(e).backgroundColor, borders: getComputedStyle(e).borderLeftWidth }));
    assert.equal(hover.box, rest.box);
    assert.equal(hover.ink, rest.ink);
    assert.notEqual(hover.color, rest.color, "hover goes to ink");
    assert.equal(hover.line, "underline");
    assert.equal(hover.bg, "rgba(0, 0, 0, 0)");
    assert.equal(hover.borders, "0px");
    await page.mouse.move(700, 600);
    for (let i = 0; i < 20 && !(await page.evaluate(() => document.activeElement?.classList.contains("back"))); i++) await page.keyboard.press("Tab");
    const focus = await back.evaluate((e) => ({ box: JSON.stringify(e.getBoundingClientRect()), ink: e.querySelector("svg").getBoundingClientRect().left, style: getComputedStyle(e).outlineStyle, width: getComputedStyle(e).outlineWidth, offset: getComputedStyle(e).outlineOffset, color: getComputedStyle(e).outlineColor, visible: e.matches(":focus-visible") }));
    assert.equal(focus.box, rest.box);
    assert.equal(focus.ink, rest.ink);
    assert.deepEqual([focus.style, focus.width, focus.offset, focus.visible], ["solid", "2px", "2px", true]);
    const live = await page.evaluate(() => {
      const p = document.createElement("span");
      p.style.color = "var(--focus)";
      document.body.append(p);
      const c = getComputedStyle(p).color;
      p.remove();
      return c;
    });
    assert.equal(focus.color, live, "the ring is the system's focus colour");
    await context.close();
  });

  test("the hit area is 44 px high and wide though the control is smaller, and it adds no layout", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/settings/library" });
    const back = page.locator("[data-view=settings] .back");
    await back.waitFor();
    const r = await back.evaluate((e) => {
      const b = e.getBoundingClientRect();
      const hits = (x, y) => e.contains(document.elementFromPoint(x, y)) || document.elementFromPoint(x, y) === e;
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      return { w: b.width, h: b.height, up: hits(cx, cy - 21), down: hits(cx, cy + 21), outsideUp: hits(cx, cy - 24), outsideDown: hits(cx, cy + 24), left: hits(b.left - 7, cy), right: hits(b.right + 7, cy) };
    });
    assert.ok(r.h < 44, `the control is ${r.h}px high`);
    assert.ok(r.up && r.down, "44 px high");
    assert.ok(!r.outsideUp && !r.outsideDown, "and not much more");
    assert.ok(r.left && r.right);
    assert.ok(r.w + 16 >= 44, `${r.w + 16}px wide with its hit area`);
    await context.close();
  });

  for (const scheme of ["light", "dark"]) {
    test(`axe is clean in ${scheme} with the back control focused from the keyboard on the Loupe, the Sweep and a Group`, async () => {
      const { page, context } = await openApp(browser, app, { colorScheme: scheme });
      const bad = {};
      for (const [name, hash, back] of views.slice(0, 3)) {
        await go(page, hash());
        await page.waitForSelector(back);
        await page.waitForTimeout(500);
        for (let i = 0; i < 25 && !(await page.evaluate(() => document.activeElement?.classList.contains("back"))); i++) await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("back")), true, `${name}: Tab reaches the back control`);
        bad[name] = serious(await axeRun(page));
      }
      assert.deepEqual(Object.entries(bad).filter(([, v]) => v.length), []);
      await context.close();
    });
  }
});
