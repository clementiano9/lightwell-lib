// Before and after pictures of the app for M8, on one library, at device scale 2.
//   node scripts/m8/shots.mjs --tag before [--out ux-steps/verification] [--only table,loupe] [--words] [--lib <saved library>]
// The library is built once in a sandbox and copied for each run, so both sets show the same frames. Nothing here reads the real ~/Taste.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { makeArt } from "./art.mjs";
import { ROOT, go, launch, startApp } from "../../tests/ui/_harness.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const tag = arg("tag", "after");
const out = resolve(arg("out", join(ROOT, "ux-steps", "verification")));
const only = arg("only", "")?.split(",").filter(Boolean);
const lib = resolve(arg("lib", join(tmpdir(), "lw-m8-library")));
const art = resolve(arg("art", join(tmpdir(), "lw-m8-art")));
const wordsOnly = process.argv.includes("--words");
mkdirSync(out, { recursive: true });
await makeArt(art);

const app = await startApp({
  empty: true,
  env: { TASTE_NET: "deny", PATH: `${join(ROOT, "dist")}:${process.env.PATH}` },
  extra({ home, state, env, cli }) {
    if (!existsSync(join(lib, "frames"))) {
      const r = spawnSync("bun", [join(ROOT, "scripts", "m8", "library.ts"), art], { cwd: ROOT, env, encoding: "utf8" });
      if (r.status !== 0) throw new Error(r.stderr + r.stdout);
      process.stderr.write(r.stdout);
      cpSync(home, lib, { recursive: true, preserveTimestamps: true });
    } else {
      cpSync(lib, home, { recursive: true, preserveTimestamps: true });
      writeFileSync(join(state, "config.json"), JSON.stringify({ sweep_weekday: new Date().getDay() }));
      cli("reindex");
    }
    // The same picture leads both sets; the daemon would pick by the day.
    const lead = readdirSync(join(home, "frames")).find((f) => f.includes("ember-ridge"));
    const uid = lead && /^uid: (\S+)/m.exec(readFileSync(join(home, "frames", lead), "utf8"))?.[1];
    const d = new Date();
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (uid) writeFileSync(join(state, "shelf.json"), JSON.stringify({ date, uid }));
  },
});
const frames = (await app.api("GET", "/api/clips?limit=100")).json.items;
const uid = (t) => frames.find((f) => f.title === t)?.uid;
await app.api("POST", "/api/digest", { prompt: "design a poster for the beat tape, dusk light and large type", harness: "claude-code", event: "manual", cwd: "/", gate: false, save: true });
await app.api("POST", "/api/digest", { prompt: "a warm landing page with one bold wordmark", harness: "claude-code", event: "manual", cwd: "/", gate: false, save: true });

const VIEWS = [
  ["table", "#/table"], ["loupe-image", `#/loupe/${uid("Ember ridge")}`],
  ["loupe-video", `#/loupe/${uid("Sun crossing")}`], ["loupe-text", `#/loupe/${uid("Type should feel like someone took their time.")}`], ["loupe-voice", `#/loupe/${uid("Voice note, menu light")}`],
  ["loupe-image-about", `#/loupe/${uid("Dusk hills")}`, "about"], ["deep", "#/deep"], ["search", "#/deep?q=warm%20poster"], ["search-none", "#/deep?q=zebra"], ["group", "#/group/dusk-and-grain"], ["sheets", "#/sheets"], ["sweep", "#/sweep"],
  ["settings", "#/settings"], ["settings-about", "#/settings/about"],
  ...["folder", "first-keep", "ai-tools", "bring-in", "done"].map((s) => [`setup-${s}`, `#/setup/${s}`]),
].filter(([n]) => !only.length || only.some((o) => n.startsWith(o)));

// Words a sighted person sees: visible text nodes and visible placeholders. Meant for the whole scrollable view, and for the first screen.
const count = () => {
  const layer = ["loupe", "deep"].map((id) => document.getElementById(id)).find((e) => e && !e.hidden) ?? document.getElementById("base");
  const rows = [];
  const seen = (el, r) => {
    if (!el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return false;
    for (let e = el; e; e = e.parentElement) {
      const c = getComputedStyle(e);
      if (c.visibility === "hidden" || c.display === "none" || Number(c.opacity) < 0.05 || e.hidden) return false;
      if (e.classList.contains("vh")) return false;
    }
    return r.width > 1 && r.height > 1;
  };
  for (const root of [document.querySelector(".top"), ...document.querySelectorAll("#dial-hint,#dial-note,#banner"), layer]) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode()); ) {
      const t = n.data.trim();
      if (!t || !/[\p{L}\p{N}]/u.test(t)) continue;
      const g = document.createRange();
      g.selectNodeContents(n);
      const r = g.getBoundingClientRect();
      if (seen(n.parentElement, r)) rows.push({ t: t.replace(/\s+/g, " "), fold: r.top < innerHeight && r.left < innerWidth, own: Boolean(n.parentElement.closest(".loupe-text, .loupe-transcript")) });
    }
    for (const i of root.querySelectorAll("input[placeholder],textarea")) {
      const t = i.value || i.placeholder;
      const r = i.getBoundingClientRect();
      if (t && !["radio", "range"].includes(i.type) && seen(i, r)) rows.push({ t, fold: r.top < innerHeight, own: i.matches("textarea") && Boolean(i.value) });
    }
  }
  const words = (l) => l.reduce((a, x) => a + x.t.split(/\s+/).filter((y) => /[\p{L}\p{N}]/u.test(y)).length, 0);
  return { all: words(rows), first: words(rows.filter((x) => x.fold)), own: words(rows.filter((x) => x.own)), strings: rows.map((x) => x.t) };
};

const browser = await launch();
const report = {};
const quick = process.argv.includes("--quick");
for (const [w, h] of quick ? [[1440, 900]] : [[1440, 900], [390, 844]]) {
  for (const colorScheme of wordsOnly || quick ? ["light"] : ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme, deviceScaleFactor: 2 });
    const page = await context.newPage();
    page.on("pageerror", (e) => console.log("ERROR", e.message));
    page.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text()));
    await page.goto(app.authUrl);
    await page.waitForSelector("html[data-ready]");
    await page.evaluate(() => { for (const k of ["setup-seen", "dial-hint-seen"]) localStorage.setItem(`lw-${k}`, "true"); });
    await page.reload();
    await page.waitForSelector("html[data-ready]");
    for (const [name, hash, open] of VIEWS) {
      await go(page, hash);
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(900);
      if (open === "about") { await page.locator("details.about summary").click().catch(() => {}); await page.waitForTimeout(250); }
      await page.mouse.move(w - 3, h - 3);
      if (!wordsOnly) await page.screenshot({ path: join(out, `m8-${tag}-${name}-${w}-${colorScheme}.png`) });
      if (colorScheme === "light") (report[name] ??= {})[w] = await page.evaluate(count);
      if (open === "about") await page.locator("details.about summary").click().catch(() => {});
    }
    await context.close();
  }
}
await browser.close();
await app.stop();
const words = join(out, `m8-${tag}-words.json`);
writeFileSync(words, JSON.stringify(report, null, 1));
for (const [k, v] of Object.entries(report)) console.log(k.padEnd(20), "1440 all", v[1440].all, "first", v[1440].first, "| 390 all", v[390]?.all, "first", v[390]?.first);
