// @dr DR-13 DR-14 DR-17 DR-24
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

describe("loupe", () => {
  let browser;
  let app;
  let plain; // a frame with no owner tags
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 60 });
    const items = (await app.api("GET", "/api/clips?limit=100")).json.items;
    plain = items.find((f) => (f.tags_owner ?? []).length === 0 && f.state === "fixed" && (f.palette ?? []).length >= 4);
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
  });

  const open = async (page, uid) => {
    await page.evaluate((u) => (location.hash = `#/loupe/${u}`), uid);
    await page.waitForSelector("#loupe [data-view=loupe] [data-note]");
  };
  const openAbout = async (page) => {
    const box = page.locator("#loupe details.about");
    if (!(await box.evaluate((e) => e.open))) await box.locator("summary").click();
    await page.waitForFunction(() => document.querySelector("#loupe details.about")?.open);
  };

  test("opening records the open for the shelf and never changes the finish", async () => {
    const { page, context } = await openApp(browser, app);
    assert.doesNotMatch(app.frameText(plain.uid), /^seen:/m);
    await open(page, plain.uid);
    assert.ok(await until(() => /^seen: \{opened: 1, last_opened: /m.test(app.frameText(plain.uid))), app.frameText(plain.uid));
    assert.match(app.frameText(plain.uid), /^state: fixed$/m);
    await context.close();
  });

  test("a note edit reaches the file within a second", async () => {
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    await page.locator("#loupe [data-note]").fill("grain over a dusk gradient, keep for the poster");
    const t0 = Date.now();
    assert.ok(await until(() => app.frameText(plain.uid).includes("grain over a dusk gradient, keep for the poster"), 1000), "the note did not reach the file");
    assert.ok(Date.now() - t0 < 1000);
    assert.match(app.frameText(plain.uid), /^note: "grain over a dusk gradient, keep for the poster"$/m);
    await page.locator("#loupe [data-note]").fill("");
    assert.ok(await until(() => !/^note:/m.test(app.frameText(plain.uid)), 1500));
    await context.close();
  });

  test("an eighth owner tag is refused in place", async () => {
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    const input = page.locator("#loupe input.tag-input");
    for (const t of ["t1", "t2", "t3", "t4", "t5", "t6", "t7"]) {
      await input.fill(t);
      await input.press("Enter");
      await page.waitForSelector(`#loupe [data-tag="${t}"]`);
    }
    await input.fill("t8");
    await input.press("Enter");
    await page.waitForFunction(() => document.querySelector("#loupe [data-tag-error]")?.textContent.includes("seven at most"));
    assert.equal(await page.locator('#loupe [data-tag="t8"]').count(), 0);
    assert.equal(await page.locator("#loupe [data-tag]").count(), 7);
    assert.match(app.frameText(plain.uid), /^tags_owner: \[t1, t2, t3, t4, t5, t6, t7\]$/m);
    // taking one away makes room again
    await page.locator('#loupe [data-tag="t7"] .tag-x').click();
    await page.waitForFunction(() => !document.querySelector('#loupe [data-tag="t7"]'));
    await context.close();
  });

  test("get full media asks first and shows the rights note", async () => {
    const kept = await app.api("POST", "/api/clips", { kind: "url", url: "http://127.0.0.1:9/example", title: "an example page" });
    assert.equal(kept.status, 202);
    const { page, context } = await openApp(browser, app);
    await open(page, kept.json.uid);
    await openAbout(page);
    const calls = [];
    page.on("request", (r) => {
      if (r.url().includes("/full-media")) calls.push(r.method());
    });
    await page.locator("#loupe [data-act=full-media]").click();
    const rights = page.locator("#loupe [data-confirm=full-media]");
    await rights.waitFor();
    assert.match(await rights.innerText(), /terms/i);
    assert.deepEqual(calls, [], "nothing is requested before the confirm");
    await page.locator("#loupe [data-act=confirm-full-media]").click();
    await page.waitForTimeout(400);
    assert.deepEqual(calls, ["POST"]);
    await context.close();
  });

  test("the loupe says where the frame was processed, and the swatches are reachable by their hex", async () => {
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    await openAbout(page);
    assert.equal((await page.locator("#loupe [data-cloud-mark]").innerText()).trim(), "processed on this Mac");
    const hexes = await page.locator("#loupe .hex").evaluateAll((els) => els.map((e) => [e.dataset.hex, e.innerText.trim(), e.getAttribute("aria-label")]));
    assert.ok(hexes.length >= 4);
    for (const [hex, text, name] of hexes) {
      assert.equal(text, "", "a swatch carries no hex text until it is hovered or focused");
      assert.match(name, new RegExp(`^colour ${hex}, copy$`));
    }
    assert.match(await page.locator("#loupe [data-path]").innerText(), /\/frames\/.+\.md$/);
    await shot(page, "loupe");
    await context.close();
  });

  test("the cloud toggle opts a frame in and out, and never claims it is local while it is away", async () => {
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    await openAbout(page);
    const toggle = page.locator("#loupe .cloud-row .toggle");
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    assert.equal((await toggle.innerText()).trim(), "cloud: off");
    await toggle.click();
    await until(async () => (await toggle.getAttribute("aria-pressed")) === "true");
    assert.equal((await toggle.innerText()).trim(), "cloud: on");
    assert.ok(await until(() => /^cloud: on$/m.test(app.frameText(plain.uid))), app.frameText(plain.uid));
    await toggle.click();
    await until(async () => (await toggle.getAttribute("aria-pressed")) === "false");
    assert.equal((await page.locator("#loupe [data-cloud-mark]").innerText()).trim(), "processed on this Mac");
    await context.close();
  });

  test("design tags sit together in one list, name their kind on hover, and one can be removed", async () => {
    const victim = (await app.api("GET", "/api/clips?limit=100")).json.items.find((f) => f.uid !== plain.uid && f.state === "fixed" && !(f.tags_owner ?? []).length);
    const file = app.frameFile(victim.uid);
    const lanes = { interface: "category", onboarding: "subcategory", glassmorphism: "style", "geometric sans": "typography", glass: "material", "card grid": "layout", fintech: "subject" };
    const text = readFileSync(file, "utf8").replace(/^tags(_why)?: .*\n/gm, "");
    const why = Object.entries(lanes).map(([t, l]) => `"${t}": "${l}, from haiku"`).join(", ");
    writeFileSync(file, text.replace(/^cloud: .*$/m, `tags: [${Object.keys(lanes).join(", ")}]\ntags_why: {${why}}\ncloud: returned`));
    app.cli("reindex");
    const { page, context } = await openApp(browser, app);
    await open(page, victim.uid);
    assert.deepEqual(await page.locator("#loupe .tags > [data-tag] .tag-text").allInnerTexts(), Object.keys(lanes));
    assert.equal(await page.locator('#loupe [data-tag="glass"]').getAttribute("title"), "material, from haiku");
    if (process.env.LW_SHOT_DIR) await page.screenshot({ path: join(process.env.LW_SHOT_DIR, "loupe.png") });
    await page.locator('#loupe [data-tag="glass"] .tag-x').click();
    await page.waitForFunction(() => !document.querySelector('#loupe [data-tag="glass"]'));
    assert.match(app.frameText(victim.uid), /^tags_removed: \[glass\]$/m);
    await context.close();
  });

  test("Settings can send every new image, and a key can be typed in", async () => {
    const { page, context } = await openApp(browser, app, { hash: "#/settings/privacy" });
    await page.locator('input[name="seg-cloud-on"]').nth(1).check({ force: true });
    await page.locator('input[name="seg-cloud-auto"]').nth(1).check({ force: true });
    await page.getByText("one still from every video, goes to Claude").waitFor();
    await page.locator('input[name="seg-cloud-provider"]').nth(1).check({ force: true });
    await page.locator("input.key-input").waitFor();
    if (process.env.LW_SHOT_DIR) await page.screenshot({ path: join(process.env.LW_SHOT_DIR, "settings.png") });
    const { cloud } = JSON.parse(readFileSync(join(app.state, "config.json"), "utf8"));
    assert.deepEqual(cloud, { enabled: true, auto: true, provider: "api" });
    await app.api("PATCH", "/api/config/cloud", { enabled: false, auto: false, provider: "cli" });
    await context.close();
  });

  test("the hex of a swatch shows on hover and on focus, and copies on click", async () => {
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    const first = page.locator("#loupe .hex").first();
    const tip = first.locator(".hex-tip");
    const hex = await first.getAttribute("data-hex");
    assert.equal(await tip.isVisible(), false);
    await first.hover();
    assert.equal(await tip.isVisible(), true);
    assert.equal((await tip.innerText()).trim(), hex);
    await page.mouse.move(5, 5);
    assert.equal(await tip.isVisible(), false);
    await page.locator("#loupe [data-note]").focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains("hex")), true);
    assert.equal(await tip.isVisible(), true);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /^Copied #[0-9a-f]{6}\.$/.test(document.querySelector("#quiet")?.innerText.trim() ?? ""));
    await context.close();
  });

  test("one order of weight: the note, the look on one line, groups and tags, one closed disclosure, then let go", async () => {
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    const kids = await page.locator("#loupe .loupe-side").evaluate((side) => [...side.children].map((e) => [e.className.split(" ")[0], Math.round(e.getBoundingClientRect().top)]));
    assert.deepEqual(kids.map((k) => k[0]), ["note-edit", "loupe-look", "loupe-sort", "about", "loupe-foot"]);
    const tops = kids.map((k) => k[1]);
    assert.deepEqual([...tops].sort((x, y) => x - y), tops, "top to bottom in that order");
    await page.locator("#loupe [data-note]").fill("grain over a dusk gradient");
    const note = await page.locator("#loupe [data-note]").evaluate((e) => ({ size: parseFloat(getComputedStyle(e).fontSize), line: getComputedStyle(e).lineHeight, weight: getComputedStyle(e).fontWeight, spacing: getComputedStyle(e).letterSpacing, style: getComputedStyle(e).fontStyle, family: getComputedStyle(e).fontFamily }));
    assert.equal(note.size, 26, "the Loupe note is set at the title size, the one exception to the note role");
    assert.equal(note.line, "32px", "with the title line height");
    assert.equal(note.weight, "400");
    assert.equal(note.style, "italic");
    assert.match(note.family, /Newsreader/);
    const title = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.cssText = "font: var(--text-title); letter-spacing: var(--tracking-title); position: absolute; visibility: hidden";
      document.body.append(probe);
      const cs = getComputedStyle(probe);
      const r = { size: cs.fontSize, line: cs.lineHeight, weight: cs.fontWeight, spacing: cs.letterSpacing, family: cs.fontFamily };
      probe.remove();
      return r;
    });
    assert.deepEqual([`${note.size}px`, note.line, note.weight, note.spacing, note.family], [title.size, title.line, title.weight, title.spacing, title.family], "it is the title role plus italic, nothing else");
    const sizes = await page.locator("#loupe .loupe-side").evaluate((side) => [...side.querySelectorAll("*")].filter((e) => !e.matches("textarea") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize)));
    assert.ok(sizes.length > 5 && Math.max(...sizes) < note.size, `the note is the only title-level line in the column: ${sizes}`);
    const headlines = await page.locator("#loupe").evaluate((layer) => [...layer.querySelectorAll("*")].filter((e) => !e.closest(".vh") && parseFloat(getComputedStyle(e).fontSize) >= 26 && ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || e.matches("textarea"))).length);
    assert.equal(headlines, 1, "the note is that screen's only line at title size or above");
    const look = await page.locator("#loupe .loupe-look").evaluate((e) => {
      const rect = (el) => el.getBoundingClientRect();
      const sw = rect(e.querySelector(".hex"));
      const mood = e.querySelector(".mood");
      return { swatches: e.querySelectorAll(".hex").length, mood: mood ? Math.abs(rect(mood).top + rect(mood).height / 2 - (sw.top + sw.height / 2)) : 0, height: rect(e).height };
    });
    assert.ok(look.swatches >= 4);
    assert.ok(look.mood < 8 && look.height < 40, JSON.stringify(look));
    assert.equal((await page.locator("#loupe .loupe-foot .let-go").innerText()).trim(), "let go");
    await page.locator("#loupe [data-note]").fill("");
    await page.locator("#loupe .back").focus();
    assert.ok(await until(() => !/^note:/m.test(app.frameText(plain.uid)), 1500));
    await context.close();
  });

  test("everything operational sits in one closed disclosure that the keyboard opens", async () => {
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    assert.equal(await page.locator("#loupe details").count(), 1);
    const box = page.locator("#loupe details.about");
    assert.equal(await box.evaluate((e) => e.open), false);
    assert.equal((await box.locator("summary").innerText()).trim(), "about this frame");
    const outside = await page.locator("#loupe").evaluate((layer) => {
      const clone = layer.cloneNode(true);
      clone.querySelector("details.about")?.remove();
      return clone.textContent;
    });
    for (const gone of ["words in it", "source", "copy path", "processed on this Mac", "cloud: off", "handed out"]) assert.ok(!outside.includes(gone), `${gone} is outside the disclosure`);
    await box.locator("summary").focus();
    await page.keyboard.press("Enter");
    assert.equal(await box.evaluate((e) => e.open), true);
    const labels = await box.locator("dt").allInnerTexts();
    for (const want of ["source", "file", "processing"]) assert.ok(labels.includes(want), `${want} in ${labels}`);
    assert.equal(labels.filter((l) => l === "processing").length, 1, "one processing row, not a separate cloud model row");
    await page.keyboard.press("Space");
    assert.equal(await box.evaluate((e) => e.open), false);
    await context.close();
  });

  test("copy path lives in the disclosure and says it copied", async () => {
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    await openAbout(page);
    await page.locator("#loupe [data-act=copy-path]").click();
    await page.waitForFunction(() => document.querySelector("#quiet")?.innerText.trim() === "Copied.");
    await context.close();
  });

  test("adding to a group and taking it out still work from the quiet tier", async () => {
    const strip = (await app.api("GET", "/api/strips")).json.items.find((s) => !(plain.strips ?? []).includes(s.slug));
    const { page, context } = await openApp(browser, app);
    await open(page, plain.uid);
    const input = page.locator("#loupe input.group-input");
    await input.fill(strip.title);
    await input.press("Enter");
    await page.waitForSelector(`#loupe [data-group="${strip.slug}"]`);
    assert.match(await page.locator(`#loupe [data-group="${strip.slug}"]`).innerText(), new RegExp(strip.title));
    await page.locator(`#loupe [data-group="${strip.slug}"] button.link`).click();
    await page.waitForFunction((slug) => !document.querySelector(`#loupe [data-group="${slug}"]`), strip.slug);
    await context.close();
  });

  test("the print stays in view beside a longer right column", async () => {
    const { page, context } = await openApp(browser, app, { viewport: { width: 1280, height: 700 } });
    await open(page, plain.uid);
    await openAbout(page);
    const media = await page.locator("#loupe .loupe-media").evaluate((e) => getComputedStyle(e).position);
    assert.equal(media, "sticky");
    await page.locator("#loupe").evaluate((layer) => {
      const spacer = document.createElement("div");
      spacer.style.setProperty("height", "1400px");
      layer.querySelector(".loupe-side").append(spacer);
    });
    await page.locator("#loupe").evaluate((layer) => layer.scrollTo(0, 500));
    await page.waitForTimeout(100);
    const top = await page.locator("#loupe .loupe-media").evaluate((e) => Math.round(e.getBoundingClientRect().top - document.querySelector("#loupe").getBoundingClientRect().top));
    assert.ok(top >= 0 && top <= 90, `print sits ${top}px under the top of the loupe while the column scrolls`);
    await context.close();
  });

  test("Esc and back return to where the loupe was opened, with focus on that frame", async () => {
    const { page, context } = await openApp(browser, app);
    const frame = page.locator("[data-ledge=pinned] button.frame").nth(2);
    const uid = await frame.getAttribute("data-frame");
    await frame.focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector("#loupe [data-view=loupe]");
    assert.equal(await page.evaluate(() => location.hash), `#/loupe/${uid}`);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#loupe", { state: "hidden" });
    assert.equal(await page.evaluate(() => location.hash), "#/table");
    assert.ok(await until(async () => (await page.evaluate(() => document.activeElement?.dataset?.frame)) === uid), "focus is back on the frame");
    // the back control does the same
    await frame.click();
    await page.waitForSelector("#loupe [data-view=loupe]");
    await page.locator("#loupe .back").click();
    await page.waitForSelector("#loupe", { state: "hidden" });
    await context.close();
  });

  test("opening with the mouse shows no focus ring; the ring comes with Tab, on the back control", async () => {
    const { page, context } = await openApp(browser, app);
    const ringed = () => page.evaluate(() => [...document.querySelectorAll("#loupe *")].filter((e) => getComputedStyle(e).outlineStyle !== "none" && parseFloat(getComputedStyle(e).outlineWidth) > 0).map((e) => e.tagName.toLowerCase() + "." + e.className));
    await page.locator("[data-ledge=pinned] button.frame").nth(1).click();
    await page.waitForSelector("#loupe [data-view=loupe] [data-note]");
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1", "focus goes to the view's heading");
    assert.equal(await page.evaluate(() => document.activeElement.closest("#loupe") !== null), true);
    assert.deepEqual(await ringed(), [], "nothing in the loupe is ringed after a mouse open");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains("back")), true, "the first Tab lands on the back control");
    assert.equal(await page.evaluate(() => document.activeElement.matches(":focus-visible")), true);
    assert.deepEqual(await ringed(), ["button.back"]);
    const ring = await page.locator("#loupe .back").evaluate((e) => ({ style: getComputedStyle(e).outlineStyle, width: getComputedStyle(e).outlineWidth, color: getComputedStyle(e).outlineColor, focus: getComputedStyle(document.documentElement).getPropertyValue("--focus") }));
    assert.equal(ring.style, "solid");
    assert.equal(ring.width, "2px");
    await context.close();
  });

  test("opening with the keyboard also lands on the heading, and the first Tab reaches back", async () => {
    const { page, context } = await openApp(browser, app);
    const frame = page.locator("[data-ledge=pinned] button.frame").nth(1);
    await frame.focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector("#loupe [data-view=loupe] [data-note]");
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1");
    assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "none");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains("back")), true);
    await context.close();
  });

  test("arrow keys step through the row the loupe was opened from", async () => {
    const { page, context } = await openApp(browser, app);
    const row = page.locator("[data-ledge=pinned]").first().locator("button.frame");
    const uids = await row.evaluateAll((els) => els.map((e) => e.dataset.frame));
    await row.first().click();
    await page.waitForSelector("#loupe [data-view=loupe]");
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction((u) => location.hash === `#/loupe/${u}`, uids[1]);
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction((u) => location.hash === `#/loupe/${u}`, uids[0]);
    await context.close();
  });

  test("let go moves the frame to let-go and undo within ten seconds brings it back", async () => {
    const victim = (await app.api("GET", "/api/clips?limit=100")).json.items.find((f) => f.uid !== plain.uid && f.state === "fixed");
    const { page, context } = await openApp(browser, app);
    await open(page, victim.uid);
    await page.locator("#loupe [data-act=let-go]").click();
    await page.waitForSelector("#loupe", { state: "hidden" });
    const id = victim.id;
    assert.ok(await until(() => existsSync(join(app.home, "let-go", id, `${id}.md`))), "frame file is in let-go");
    assert.ok(existsSync(join(app.home, "let-go", id, "assets")), "assets moved with it");
    assert.equal(existsSync(join(app.home, "frames", `${id}.md`)), false);
    const line = await page.locator("#quiet").innerText();
    assert.match(line, /let go\. moved to .*let-go, not deleted\./);
    await page.locator("#quiet button").click();
    assert.ok(await until(() => existsSync(join(app.home, "frames", `${id}.md`))), "undo restores the file");
    assert.equal(existsSync(join(app.home, "let-go", id, `${id}.md`)), false);
    await context.close();
  });

  test("a latent frame opens as a matte print and says it is still developing", async () => {
    const latent = (await app.api("GET", "/api/clips?state=latent&limit=5")).json.items[0];
    const { page, context } = await openApp(browser, app);
    await open(page, latent.uid);
    assert.equal(await page.locator("#loupe .loupe-matte").count(), 1);
    const text = await page.locator("#loupe").innerText();
    assert.match(text, /still developing on this Mac/);
    assert.doesNotMatch(text, /reindex/, "a new keep is not called stuck");
    await context.close();
  });

  test("after a day in developing the loupe names the way out", async () => {
    const latent = (await app.api("GET", "/api/clips?state=latent&limit=5")).json.items[0];
    const file = app.frameFile(latent.uid);
    const old = new Date(Date.now() - 3 * 86_400_000).toISOString().replace(/\.\d+Z$/, "+00:00");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^captured_at: .*$/m, `captured_at: ${old}`));
    assert.ok(await until(async () => (await app.api("GET", `/api/clips/${latent.uid}`)).json.captured_at.startsWith(old.slice(0, 10)), 3000));
    const { page, context } = await openApp(browser, app);
    await open(page, latent.uid);
    assert.equal((await page.locator("#loupe .developing-line").innerText()).trim(), "still developing on this Mac. If it never does: taste reindex --enrich-missing");
    await context.close();
  });

  test("a frame kept from a file says so, and says it is not in a group yet", async () => {
    const latent = (await app.api("GET", "/api/clips?state=latent&limit=5")).json.items.find((f) => !f.source?.url);
    const { page, context } = await openApp(browser, app);
    await open(page, latent.uid);
    await openAbout(page);
    const facts = await page.locator("#loupe .facts").innerText();
    assert.match(facts, /source\s+file kept/);
    assert.doesNotMatch(facts, /link and thumbnail kept|kept from a file/);
    assert.match(await page.locator("#loupe [data-groups]").innerText(), /not in a group yet/);
    await context.close();
  });

  test("the words in it are a tidy line, with the whole text one click away", async () => {
    const victim = (await app.api("GET", "/api/clips?limit=100")).json.items.find((f) => f.uid !== plain.uid && f.state === "fixed" && !/## Text seen/.test(app.frameText(f.uid)));
    const file = app.frameFile(victim.uid);
    const noisy = ["7:45 AM", "@ *", "Your Collection", "COLOR", "BRIDGE", "Coated", "All Color Guides", "^", "Pantone Matching System, the fashion, home and interiors guides for designers and printers", "Cotton Paper Volume 2"];
    writeFileSync(file, `${readFileSync(file, "utf8").replace(/\s*$/, "\n")}\n## Text seen\n${noisy.join("\n")}\n`);
    assert.ok(await until(async () => ((await app.api("GET", `/api/clips/${victim.uid}`)).json.sections?.text_seen ?? "").includes("Your Collection"), 3000));
    const { page, context } = await openApp(browser, app);
    await open(page, victim.uid);
    await openAbout(page);
    const words = page.locator("#loupe .facts .words");
    const line = (await words.innerText()).trim();
    assert.match(line, /^Your Collection COLOR BRIDGE Coated All Color Guides/);
    assert.doesNotMatch(line, /7:45|@|\*|\^/);
    assert.ok(line.length <= 121, `${line.length} characters`);
    assert.match(line, /…$/);
    const more = page.locator("#loupe [data-act=words-more]");
    assert.equal(await more.getAttribute("aria-expanded"), "false");
    await more.click();
    assert.equal(await more.getAttribute("aria-expanded"), "true");
    const full = await words.innerText();
    assert.match(full, /7:45 AM/);
    assert.match(full, /Cotton Paper Volume 2/);
    await more.click();
    assert.equal((await words.innerText()).trim(), line);
    await context.close();
  });
});
