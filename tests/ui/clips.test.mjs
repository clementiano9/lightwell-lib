// @dr DR-14 DR-19 DR-23
// Clips on a wall: which play, when they stop, and what they cost while scrolling. Every file here is made by ffmpeg.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "./_node.mjs";
import { axeRun, go, launch, openApp, serious, startApp } from "./_harness.mjs";

const DIR = join(tmpdir(), "lw-ui-clips-v1");
const ff = (name, input, ...args) => {
  const out = join(DIR, name);
  if (existsSync(out)) return out;
  mkdirSync(DIR, { recursive: true });
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", input, ...args, out], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${name}: ${r.stderr}`);
  return out;
};
const H264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast"];
const src = (size, d = 4, hue = 0) => `testsrc2=size=${size}:rate=30:duration=${d},hue=h=${hue}`;
const FORMATS = {
  "h264.mp4": () => ff("h264.mp4", src("640x360"), ...H264),
  "h264.mov": () => ff("h264.mov", src("360x640"), ...H264),
  "hevc.mov": () => ff("hevc.mov", src("640x360"), "-c:v", "hevc_videotoolbox", "-tag:v", "hvc1", "-b:v", "2M"),
  "vp9.webm": () => ff("vp9.webm", src("640x360"), "-c:v", "libvpx-vp9", "-b:v", "1M", "-deadline", "realtime", "-cpu-used", "8"),
  "4k.mp4": () => ff("4k.mp4", src("3840x2160"), ...H264, "-b:v", "30M"),
};

const settle = (page, ms = 900) => page.waitForTimeout(ms);
const playing = (page, root = "#base") => page.evaluate((r) => [...document.querySelectorAll(`${r} button.frame video`)].filter((v) => !v.paused && v.currentTime > 0).map((v) => v.closest("button").getAttribute("aria-label").split(",")[0]), root);
const loaded = (page) => page.evaluate(() => [...document.querySelectorAll("button.frame video")].filter((v) => v.getAttribute("src")).length);
const setHidden = (page, v) => page.evaluate((hidden) => {
  Object.defineProperty(document, "visibilityState", { get: () => (hidden ? "hidden" : "visible"), configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}, v);

describe("each format", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({
      empty: true,
      enrich: true,
      extra: ({ cli }) => {
        for (const [name, make] of Object.entries(FORMATS)) {
          const r = cli("add", make(), "--title", name);
          if (r.status !== 0) throw new Error(r.stderr);
        }
        cli("enrich", "--drain");
      },
    });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  for (const name of Object.keys(FORMATS)) {
    test(`${name} plays on the image page, or says it can't and offers the path`, async () => {
      const f = (await app.api("GET", "/api/clips?limit=20")).json.items.find((x) => x.title === name);
      const { page, context } = await openApp(browser, app, { hash: `#/loupe/${f.uid}` });
      await page.waitForFunction(() => document.querySelector("#loupe [data-cannot-play]") || (document.querySelector("#loupe video")?.currentTime ?? 0) > 1.2, null, { timeout: 10_000 });
      const m = await page.evaluate(() => {
        const v = document.querySelector("#loupe video");
        return v ? { w: v.videoWidth, h: v.videoHeight, t: v.currentTime } : null;
      });
      console.log(`${name}: ${m ? `plays ${m.w}x${m.h}` : "cannot play in this browser; the still and the path are shown"}`);
      if (!m) assert.equal(await page.locator("#loupe .chip-word", { hasText: "copy path" }).count(), 1);
      if (name !== "hevc.mov") assert.ok(m, `${name} must play`);
      await context.close();
    });
  }
});

describe("a wall of clips", () => {
  let browser;
  let app;
  before(async () => {
    browser = await launch();
    app = await startApp({
      empty: true,
      enrich: true,
      extra: ({ cli }) => {
        for (let i = 0; i < 20; i++) {
          const file = ff(`wall-${i}.mp4`, src(i % 4 === 1 ? "720x1280" : "1280x720", i === 0 ? 40 : 5, i * 18), ...H264, "-b:v", "3M");
          const r = cli("add", file, "--title", `clip ${i}`);
          if (r.status !== 0) throw new Error(r.stderr);
        }
        cli("enrich", "--drain");
      },
    });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  test("four play on a wide window and two on a narrow one, silent, in view, and named as clips", async () => {
    for (const [width, height, cap] of [[1440, 900, 4], [390, 844, 2]]) {
      const { page, context } = await openApp(browser, app, { viewport: { width, height } });
      await page.waitForFunction((n) => [...document.querySelectorAll("#base button.frame video")].filter((v) => !v.paused).length === n, cap, { timeout: 8000 });
      for (let i = 0; i < 12; i++) {
        await page.mouse.move(width / 2, height / 2);
        await page.mouse.wheel(0, 160);
        await page.waitForTimeout(120);
        const n = (await playing(page)).length;
        assert.ok(n <= cap, `${n} playing at step ${i}`);
      }
      const facts = await page.evaluate(() => [...document.querySelectorAll("#base button.frame video")].map((v) => {
        const r = v.getBoundingClientRect();
        const box = document.querySelector("#base").getBoundingClientRect();
        return { muted: v.muted, inline: v.playsInline, tab: v.tabIndex, hidden: v.getAttribute("aria-hidden"), on: !v.paused, share: Math.max(0, Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)) / r.height };
      }));
      assert.ok(facts.every((f) => f.muted && f.inline && f.tab === -1 && f.hidden === "true"), JSON.stringify(facts));
      assert.ok(facts.filter((f) => f.on).every((f) => f.share >= 0.24), JSON.stringify(facts));
      assert.match(await page.locator("#base button.frame[data-clip]").first().getAttribute("aria-label"), /, clip, /);
      await context.close();
    }
  });

  test("out of view, a hidden tab and the image page each stop them; coming back starts them", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 } });
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
    await setHidden(page, true);
    await settle(page, 200);
    assert.deepEqual(await playing(page), [], "hidden tab");
    await setHidden(page, false);
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);

    const top = (await playing(page, "[data-ledge=fresh]"))[0];
    const fresh = page.locator("[data-ledge=fresh] ul.wall");
    await fresh.evaluate((e) => (e.scrollLeft = e.scrollWidth));
    await settle(page);
    assert.ok(!(await playing(page)).includes(top), `${top} went out of view`);
    await fresh.evaluate((e) => (e.scrollLeft = 0));
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);

    await page.locator("#base button.frame.is-playing").first().click();
    await page.waitForSelector("#loupe video");
    await settle(page);
    assert.deepEqual(await playing(page), [], "the image page is open");
    await page.waitForFunction(() => !document.querySelector("#loupe video").paused);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);

    await go(page, "#/deep");
    await page.waitForSelector("#deep button.frame[data-clip]");
    await settle(page);
    assert.deepEqual(await playing(page), [], "the drawer covers the table");
    assert.ok((await playing(page, "#deep")).length <= 4);
    await context.close();
  });

  test("the pointer and the keyboard come first, and the image page goes on from the same moment", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 } });
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
    const still = await page.evaluate(() => [...document.querySelectorAll("#base button.frame[data-clip]:not(.is-playing)")].find((b) => {
      const r = b.getBoundingClientRect();
      return r.top > 60 && r.bottom < innerHeight && r.width;
    })?.dataset.frame);
    assert.ok(still, "a fifth clip is in view");
    const at = page.locator(`#base button.frame[data-frame="${still}"]`).first();
    await at.hover();
    await page.waitForFunction((u) => document.querySelector(`#base [data-frame="${u}"]`).classList.contains("is-playing"), still);
    assert.equal((await playing(page)).length, 4);
    await settle(page, 1200);
    const t = await at.locator("video").evaluate((v) => v.currentTime);
    await at.click();
    await page.waitForSelector("#loupe video.is-ready");
    const u = await page.locator("#loupe video").evaluate((v) => v.currentTime);
    assert.ok(Math.abs(u - t) < 1, `${t.toFixed(2)} on the wall, ${u.toFixed(2)} on the page`);
    await context.close();
  });

  test("one control holds them still, it is remembered, and Settings says the same", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 } });
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
    const button = page.locator("#clips-btn");
    assert.equal(await button.getAttribute("aria-label"), "Hold clips still");
    await button.click();
    await settle(page, 200);
    assert.deepEqual(await playing(page), []);
    assert.equal(await button.getAttribute("aria-label"), "Play clips");
    assert.ok(await page.locator("#base .corner").first().isVisible(), "a still clip is marked");
    await page.reload();
    await page.waitForSelector("html[data-ready]");
    await settle(page, 1200);
    assert.deepEqual(await playing(page), [], "still after a reload");
    await go(page, "#/settings/about");
    const choice = page.locator("[data-choice=seg-Clips]");
    assert.equal(await choice.locator("input[value=still]").isChecked(), true);
    await choice.locator("input[value=play]").check();
    await go(page, "#/table");
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
    await context.close();
  });

  test("with reduced motion they start still, and play only when asked", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await settle(page, 1500);
    assert.deepEqual(await playing(page), []);
    assert.equal(await loaded(page), 0, "and nothing is loaded");
    await page.locator("#clips-btn").click();
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
    await context.close();
  });

  test("reduced motion chosen in the app holds them too, and undoing it brings the earlier choice back", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 }, hash: "#/settings/about" });
    await page.locator("[data-choice=seg-Motion] input[value=reduce]").check();
    assert.equal(await page.locator("[data-choice=seg-Clips] input[value=still]").isChecked(), true);
    await go(page, "#/table");
    await settle(page);
    assert.deepEqual(await playing(page), []);
    await go(page, "#/settings/about");
    await page.locator('[data-choice=seg-Motion] input[value=""]').check();
    await go(page, "#/table");
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
    await context.close();
  });

  test("a clip that does not start in four seconds gives its place to the next", async () => {
    const { page, context } = await openApp(browser, app, { signedIn: false, viewport: { width: 1440, height: 900 } });
    let first = null;
    await page.route(/original\.mp4/, (route) => {
      first ??= route.request().url();
      return route.request().url() === first ? undefined : route.continue(); // the first one never answers
    });
    await page.goto(app.authUrl);
    await page.waitForSelector("html[data-ready]");
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 3);
    await settle(page, 1500);
    assert.equal((await playing(page)).length, 3, "it is still being waited for");
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4, null, { timeout: 6000 });
    await context.close();
  });

  test("thirty seconds after leaving the view a clip lets go of its file, and it plays again on return", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 } });
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
    await page.locator("#clips-btn").click();
    assert.ok((await loaded(page)) >= 4, "held still, the files are kept for a while");
    await settle(page, 28_000);
    assert.ok((await loaded(page)) >= 4);
    await settle(page, 3500);
    assert.equal(await loaded(page), 0);
    await page.locator("#clips-btn").click();
    await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
    await context.close();
  });

  test("a clip over thirty seconds loops its first twelve", async () => {
    const f = (await app.api("GET", "/api/clips?limit=30")).json.items.find((x) => x.title === "clip 0");
    const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 } });
    const frame = page.locator(`#base button.frame[data-frame="${f.uid}"]`).first();
    await frame.scrollIntoViewIfNeeded();
    await frame.hover();
    await page.waitForFunction((u) => document.querySelector(`#base [data-frame="${u}"]`).classList.contains("is-playing"), f.uid);
    const after = await frame.locator("video").evaluate(async (v) => {
      v.currentTime = 13.2;
      await new Promise((r) => setTimeout(r, 1200));
      return v.currentTime;
    });
    assert.ok(after < 4, `${after}`);
    await context.close();
  });

  test("axe is clean while clips play", async () => {
    for (const colorScheme of ["light", "dark"]) {
      const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 }, colorScheme });
      await page.waitForFunction(() => document.querySelectorAll("#base .is-playing").length === 4);
      assert.deepEqual(serious(await axeRun(page)), []);
      await context.close();
    }
  });

  test("scrolling a page of twenty clips stays smooth", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 1440, height: 900 }, hash: "#/deep?q=clip" });
    await page.waitForFunction(() => document.querySelectorAll("#deep .is-playing").length === 4);
    assert.ok((await page.locator("#deep button.frame[data-clip]").count()) >= 20);
    const run = () => page.evaluate(async () => {
      const el = document.querySelector("#deep");
      const gaps = [];
      const long = [];
      const po = new PerformanceObserver((l) => long.push(...l.getEntries().map((e) => e.duration)));
      po.observe({ type: "longtask" });
      let last = performance.now();
      const end = el.scrollHeight - el.clientHeight;
      const began = last;
      await new Promise((done) => {
        const step = (now) => {
          gaps.push(now - last);
          last = now;
          const p = ((now - began) / 1500) % 2;
          el.scrollTop = end * (p < 1 ? p : 2 - p);
          now - began < 6000 ? requestAnimationFrame(step) : done();
        };
        requestAnimationFrame(step);
      });
      po.disconnect();
      gaps.sort((a, b) => a - b);
      return { frames: gaps.length, median: gaps[Math.floor(gaps.length / 2)], p95: gaps[Math.floor(gaps.length * 0.95)], worst: gaps.at(-1), over33: gaps.filter((g) => g > 34).length, longTasks: long.length };
    });
    const withClips = await run();
    await page.locator("#clips-btn").click();
    await settle(page, 300);
    const still = await run();
    const say = (n, m) => console.log(`scroll, ${n}: ${m.frames} frames in 6 s, median ${m.median.toFixed(1)} ms, 95th ${m.p95.toFixed(1)} ms, worst ${m.worst.toFixed(1)} ms, ${m.over33} over 34 ms, ${m.longTasks} long tasks`);
    say("clips playing", withClips);
    say("clips still", still);
    // Chrome draws a page at the rate of the clips on it, 30 a second here; what must not happen is a missed frame or a blocked thread.
    assert.ok(withClips.p95 <= 34, `95th percentile ${withClips.p95} ms`);
    assert.ok(withClips.over33 <= withClips.frames * 0.02, `${withClips.over33} late frames`);
    assert.ok(withClips.longTasks <= 1, `${withClips.longTasks} long tasks`);
    await context.close();
  });
});
