// Pictures of ux-steps/step-6c-m8-mock.html and its visible word counts.
//   node scripts/m8/mock-shots.mjs [out folder]
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, launch } from "../../tests/ui/_harness.mjs";

const out = resolve(process.argv[2] ?? join(ROOT, "ux-steps", "verification"));
const base = pathToFileURL(join(ROOT, "ux-steps", "step-6c-m8-mock.html")).href;
const VIEWS = [
  ["table", "#/table"],
  ["image", "#/image/ember-ridge"],
  ["clip", "#/image/sun-crossing"],
  ["clip-link", "#/image/how-a-paper-lamp-is-made"],
  ["search", "#/search/warm%20poster"],
  ["deep", "#/deep"],
  ["settings", "#/settings"],
];

const count = () => {
  const root = document.querySelector(".image") ?? document.querySelector("#app");
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const list = [];
  for (let n; (n = walk.nextNode()); ) {
    const t = n.data.trim();
    if (!/[\p{L}\p{N}]/u.test(t) || n.parentElement.closest(".vh, textarea")) continue;
    let shown = true;
    for (let e = n.parentElement; e; e = e.parentElement) {
      const c = getComputedStyle(e);
      if (c.display === "none" || Number(c.opacity) < 0.05) shown = false;
    }
    if (shown) list.push(t);
  }
  for (const i of root.querySelectorAll("input[placeholder], textarea")) if (i.offsetWidth) list.push(i.value || i.placeholder);
  return { words: list.reduce((a, t) => a + t.split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length, 0), list };
};

const browser = await launch();
for (const [width, height] of [[1440, 900], [390, 844]]) {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: theme, hasTouch: width < 600, isMobile: width < 600 });
    const page = await context.newPage();
    page.on("pageerror", (e) => console.log("ERROR", e.message));
    for (const [name, hash] of VIEWS) {
      await page.goto("about:blank");
      await page.goto(`${base}?bare=1${hash}`);
      await page.waitForTimeout(1300);
      await page.screenshot({ path: join(out, `m8-mock-${name}-${width}-${theme}.png`) });
      if (theme !== "light") continue;
      const c = await page.evaluate(count);
      const m = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, playing: document.querySelectorAll(".is-playing").length }));
      console.log(name.padEnd(10), width, "words", c.words, "overflow", m.overflow, "playing", m.playing, width === 1440 ? JSON.stringify(c.list) : "");
    }
    await context.close();
  }
}
await browser.close();
