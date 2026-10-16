// @dr DR-23
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, appendFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "./_node.mjs";
import { go, launch, openApp, ROOT, startApp } from "./_harness.mjs";

const BUN = existsSync(join(process.env.HOME ?? "", ".bun", "bin", "bun")) ? join(process.env.HOME, ".bun", "bin", "bun") : "bun";
const check = (...args) => spawnSync(BUN, [join(ROOT, "scripts", "tokens-check.ts"), ...args], { cwd: ROOT, encoding: "utf8" });

// --text-* roles as tokens.css states them
function tokenRoles() {
  const css = readFileSync(join(ROOT, "app", "tokens.css"), "utf8");
  const tracking = new Map([...css.matchAll(/--tracking-([a-z]+):\s*(-?[\d.]+em);/g)].map((m) => [m[1], m[2]]));
  return [...css.matchAll(/--text-([a-z]+):\s*(italic )?(\d{3}) (\d+)px\/(\d+)px var\(--font-(voice|chrome)\);/g)].map((m) => ({
    name: m[1],
    italic: Boolean(m[2]),
    weight: Number(m[3]),
    size: Number(m[4]),
    line: Number(m[5]),
    family: m[6] === "voice" ? "Newsreader" : "Commissioner",
    tracking: tracking.get(m[1]),
  }));
}

describe("type roles", () => {
  test("tokens.css has at most nine roles, each with its own tracking, and the check passes", () => {
    const roles = tokenRoles();
    assert.ok(roles.length >= 8 && roles.length <= 9, `${roles.length} roles`);
    assert.ok(roles.every((r) => r.tracking), "every role has a tracking token");
    assert.deepEqual(roles.filter((r) => r.italic).map((r) => r.name), ["note"], "italic belongs to note alone in the tokens");
    const r = check();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout.trim().split("\n").at(-1), /^tokens PASS source=step-7$/);
    assert.match(r.stdout, /type PASS roles=\d+ css=\d+ exceptions=1/);
  });

  test("type.css holds the one italic exception: the Loupe note is the title role in italic, written once", () => {
    const css = readFileSync(join(ROOT, "app", "type.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const italic = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\bitalic\b/.test(m[2])).map((m) => [m[1].trim(), m[2].replace(/\s+/g, " ").trim()]);
    assert.deepEqual(italic, [[".loupe-side .note-input", "font: italic var(--text-title); letter-spacing: var(--tracking-title);"]]);
    for (const f of ["base.css", "views.css", "loupe.css", "pages.css"]) assert.doesNotMatch(readFileSync(join(ROOT, "app", f), "utf8"), /italic/, `${f} sets no italic`);
  });

  test("the check allows that one rule and fails on any other italic", () => {
    const base = mkdtempSync(join(tmpdir(), "lw-italic-"));
    const run = (name, edit) => {
      const dir = join(base, name);
      cpSync(join(ROOT, "app"), join(dir, "app"), { recursive: true });
      edit(join(dir, "app"));
      return check("--app", join(dir, "app"));
    };
    const typeCss = (dir) => join(dir, "type.css");
    const exception = ".loupe-side .note-input { font: italic var(--text-title); letter-spacing: var(--tracking-title); }";
    try {
      assert.equal(run("clean", () => {}).status, 0);
      const cases = {
        "another selector in italic": [(d) => appendFileSync(typeCss(d), "\n.x { font: italic var(--text-body); letter-spacing: var(--tracking-body); }\n"), "sets italic"],
        "the exception values on another selector": [(d) => appendFileSync(typeCss(d), "\n.x { font: italic var(--text-title); letter-spacing: var(--tracking-title); }\n"), ".x sets italic"],
        "the exception shared with a second selector": [(d) => writeFileSync(typeCss(d), readFileSync(typeCss(d), "utf8").replace(".loupe-side .note-input {", ".loupe-side .note-input, .other {")), "sets italic"],
        "the exception with another role": [(d) => writeFileSync(typeCss(d), readFileSync(typeCss(d), "utf8").replace(exception, ".loupe-side .note-input { font: italic var(--text-ledge); letter-spacing: var(--tracking-ledge); }")), "sets italic"],
        "the exception without its tracking": [(d) => writeFileSync(typeCss(d), readFileSync(typeCss(d), "utf8").replace(exception, ".loupe-side .note-input { font: italic var(--text-title); }")), "sets italic"],
        "the exception written twice": [(d) => appendFileSync(typeCss(d), `\n${exception}\n`), "at most once"],
        "a font-style italic": [(d) => appendFileSync(join(d, "pages.css"), "\n.x { font-style: italic; }\n"), "font-style: italic"],
        "the exception outside type.css": [(d) => appendFileSync(join(d, "loupe.css"), `\n${exception}\n`), "belongs in type.css"],
      };
      for (const [name, [edit, want]] of Object.entries(cases)) {
        const r = run(name.replace(/\W+/g, "-"), edit);
        assert.notEqual(r.status, 0, `${name} must fail`);
        assert.ok(r.stderr.includes(want) || r.stderr.includes("not a type role token"), `${name}: ${r.stderr}`);
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test("the check fails on a literal font size, line height, family, weight, tracking, uppercase or inline style", () => {
    const dir = mkdtempSync(join(tmpdir(), "lw-type-"));
    try {
      cpSync(join(ROOT, "app"), join(dir, "app"), { recursive: true });
      appendFileSync(join(dir, "app", "pages.css"), "\n.x { font-size: 14px; line-height: 1.5; font-weight: 650; }\n.y { font: 12px/1.55 monospace; letter-spacing: 0.1em; text-transform: uppercase; }\n.z { font: var(--text-meta); }\n");
      appendFileSync(join(dir, "app", "dom.js"), '\nexport const bad = (el) => { el.style.fontSize = "14px"; };\n');
      const r = check("--app", join(dir, "app"));
      assert.notEqual(r.status, 0);
      for (const want of ["font-size: 14px", "line-height: 1.5", "font-weight: 650", "font: 12px/1.55 monospace", "letter-spacing: 0.1em", "text-transform: uppercase", "font: var(--text-meta) belongs in type.css", "fontSize"]) {
        assert.ok(r.stderr.includes(want), `names ${want}\n${r.stderr}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the Type roles table in UX-DESIGN-SYSTEM.md is tokens.css, word for word", () => {
    const doc = readFileSync(join(ROOT, "ux-steps", "UX-DESIGN-SYSTEM.md"), "utf8");
    const section = doc.slice(doc.indexOf("## Type roles"), doc.indexOf("\n## ", doc.indexOf("## Type roles") + 5));
    const rows = new Map(section.split("\n").filter((l) => /^\| [a-z]+ \|/.test(l) && !l.startsWith("| Role")).map((l) => {
      const c = l.split("|").map((x) => x.trim());
      return [c[1], c];
    }));
    const roles = tokenRoles();
    assert.ok(section.includes(".loupe-side .note-input { font: italic var(--text-title);"), "the exception is written into the section, in one place");
    assert.deepEqual([...rows.keys()].sort(), roles.map((r) => r.name).sort());
    for (const r of roles) {
      const c = rows.get(r.name);
      assert.equal(c[2], r.family + (r.italic ? " italic" : ""), `${r.name} family`);
      assert.equal(c[3], String(r.weight), `${r.name} weight`);
      assert.equal(c[4], `${r.size}/${r.line}`, `${r.name} size and line height`);
      assert.equal(c[5].replace(/^\+/, "").replace(/^0$/, "0em"), r.tracking.replace(/^\+/, ""), `${r.name} tracking`);
    }
  });
});

describe("type on every screen", () => {
  let browser;
  let app;
  let empty;
  let sheetId;
  before(async () => {
    browser = await launch();
    app = await startApp({ frames: 80 });
    empty = await startApp({ empty: true });
    sheetId = JSON.parse(app.cli("digest", "--for", "warm poster", "--save", "--json").stdout).sheet_id;
    await app.api("POST", "/api/strips", { title: "late light" });
  });
  after(async () => {
    await browser?.close();
    await app?.stop();
    await empty?.stop();
  });

  // What every visible piece of text is set in, as the browser computed it, against the role tokens as the browser computes them.
  const measure = () => {
    const names = [];
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (!rule.style) continue;
        for (const p of rule.style) if (p.startsWith("--text-")) names.push(p.slice(7));
      }
    }
    const key = (cs) => [cs.fontFamily.split(",")[0].replace(/["']/g, "").trim(), cs.fontStyle, cs.fontWeight, cs.fontSize, cs.lineHeight, cs.letterSpacing].join(" | ");
    const roles = {};
    for (const name of names) {
      const probe = document.createElement("span");
      probe.style.cssText = `font: var(--text-${name}); letter-spacing: var(--tracking-${name}); position: absolute; visibility: hidden`;
      document.body.append(probe);
      roles[name] = key(getComputedStyle(probe));
      probe.remove();
    }
    // the one named exception: the Loupe note, the title role in italic
    const exception = document.createElement("span");
    exception.style.cssText = "font: italic var(--text-title); letter-spacing: var(--tracking-title); position: absolute; visibility: hidden";
    document.body.append(exception);
    roles["title-italic"] = key(getComputedStyle(exception));
    exception.remove();
    const byKey = Object.fromEntries(Object.entries(roles).map(([n, k]) => [k, n]));
    const stray = [];
    const used = {};
    for (const el of document.body.querySelectorAll("*")) {
      if (el.closest("[hidden], .vh, svg, script, style")) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const field = el.matches("input:not([type=radio]):not([type=checkbox]):not([type=range]), textarea");
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
      const text = own || (field ? el.value || el.placeholder : "");
      const box = el.getBoundingClientRect();
      if (!text || !box.width || !box.height) continue;
      const role = byKey[key(cs)];
      if (!role) stray.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : ""} "${text.slice(0, 24)}" ${key(cs)}`);
      else used[role] = (used[role] ?? 0) + 1;
    }
    return { names, stray: [...new Set(stray)], used };
  };

  const views = (uid) => [
    ["table", "#/table"],
    ["loupe", `#/loupe/${uid}`],
    ["deep", "#/deep"],
    ["deep results", "#/deep?q=warm"],
    ["sheets", `#/sheets/${sheetId}`],
    ["sweep", "#/sweep"],
    ["group", "#/group/dusk-and-grain"],
    ["settings", "#/settings/library"],
    ["settings about", "#/settings/about"],
    ["setup", "#/setup/folder"],
  ];

  for (const width of [1280, 390]) {
    test(`every piece of text is one of the roles, and no screen has two headlines, at ${width} px`, async () => {
      const { page, context } = await openApp(browser, app, { viewport: { width, height: width === 390 ? 844 : 900 } });
      const uid = await page.locator("[data-ledge=pinned] button.frame").first().getAttribute("data-frame");
      const bad = [];
      for (const [name, hash] of views(uid)) {
        await go(page, hash);
        await page.waitForTimeout(600);
        await page.evaluate(() => document.fonts.ready);
        if (name === "loupe") await page.locator("#loupe details.about summary").click();
        if (name === "sheets") await page.locator("[data-sheet] details.received summary").click();
        const m = await page.evaluate(measure);
        assert.ok(m.names.length <= 9, `${m.names.length} roles`);
        if (m.stray.length) bad.push([name, m.stray]);
        const headlines = (m.used.display ?? 0) + (m.used.title ?? 0) + (m.used["title-italic"] ?? 0);
        if (headlines > 1) bad.push([name, `${headlines} display or title lines`]);
        const italicTitle = m.used["title-italic"] ?? 0;
        if (name === "loupe" && (italicTitle !== 1 || (m.used.title ?? 0) !== 0)) bad.push([name, `the Loupe note should be its one title-level line, got ${italicTitle} italic and ${m.used.title ?? 0} upright`]);
        if (name !== "loupe" && italicTitle) bad.push([name, "the italic title exists on the Loupe only"]);
      }
      assert.deepEqual(bad, []);
      await context.close();
    });
  }

  test("the measure is not blind: a 14 px line that is in no role is named", async () => {
    const { page, context } = await openApp(browser, app);
    await page.evaluate(() => {
      const p = document.createElement("p");
      p.textContent = "a line of its own size";
      p.style.cssText = "font: 400 14px/20px sans-serif";
      document.querySelector("#base").append(p);
    });
    const m = await page.evaluate(measure);
    assert.equal(m.stray.length, 1, m.stray.join("\n"));
    assert.match(m.stray[0], /a line of its own size/);
    await context.close();
  });

  test("an empty table speaks in display once, and the Sheets headline is the title role, not display", async () => {
    const { page, context } = await openApp(browser, empty);
    await go(page, "#/table");
    await page.waitForSelector("[data-view=table] [data-empty]");
    await page.evaluate(() => document.fonts.ready);
    const m = await page.evaluate(measure);
    assert.deepEqual(m.stray, []);
    assert.equal(m.used.display, 1);
    assert.equal(m.used.title ?? 0, 0);
    await context.close();

    const sheet = await openApp(browser, app, { hash: `#/sheets/${sheetId}` });
    await sheet.page.waitForSelector("[data-sheet] .sheet-task-line");
    const task = await sheet.page.locator(".sheet-task-line").evaluate((e) => {
      const probe = document.createElement("span");
      probe.style.cssText = "font: var(--text-title); letter-spacing: var(--tracking-title); position: absolute; visibility: hidden";
      document.body.append(probe);
      const want = getComputedStyle(probe);
      const cs = getComputedStyle(e);
      return { got: [cs.fontSize, cs.lineHeight, cs.fontWeight, cs.fontFamily], want: [want.fontSize, want.lineHeight, want.fontWeight, want.fontFamily], lines: Math.round(e.getBoundingClientRect().height / parseFloat(cs.lineHeight)) };
    });
    assert.deepEqual(task.got, task.want);
    assert.equal(task.got[0], "26px");
    assert.ok(task.lines <= 2, `${task.lines} lines`);
    await sheet.context.close();
  });
});
