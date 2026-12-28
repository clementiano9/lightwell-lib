// The mock's states and clip rules, checked in Chrome.  node scripts/m8/mock-states.mjs [out folder]
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, launch } from "../../tests/ui/_harness.mjs";
const out = resolve(process.argv[2] ?? join(ROOT, "ux-steps", "verification"));
const base = pathToFileURL(join(ROOT, "ux-steps", "step-6c-m8-mock.html")).href;
const axe = readFileSync(join(ROOT, "node_modules", "axe-core", "axe.min.js"), "utf8");
const browser = await launch();
const open = async (hash, opts = {}) => {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, ...opts });
  const page = await c.newPage();
  page.on("pageerror", (e) => console.log("ERROR", e.message));
  await page.goto(`${base}?bare=1${hash}`);
  await page.waitForTimeout(1100);
  return page;
};
const say = (n, ok, d = "") => console.log(ok ? "PASS" : "FAIL", n, d);
const playing = (p) => p.evaluate(() => [...document.querySelectorAll(".frame.is-playing")].map((b) => b.dataset.id));
const snap = (p, n) => p.screenshot({ path: join(out, `m8-mock-state-${n}.png`) });

let p = await open("#/table");
let on = await playing(p);
say("at most four clips play, more than none", on.length > 0 && on.length <= 4, on.join(" "));
await p.waitForTimeout(700);
const t0 = await p.evaluate(() => document.querySelector('[data-id="sun-crossing"] video').currentTime);
await p.click('[data-id="sun-crossing"]');
await p.waitForTimeout(500);
const t1 = await p.evaluate(() => document.querySelector(".image video").currentTime);
say("the image page goes on from the same moment", t1 > t0 && t1 - t0 < 1.5, `${t0.toFixed(2)} then ${t1.toFixed(2)}`);
say("the table holds still behind the image page", (await playing(p)).length === 0);
await p.keyboard.press("Escape");
await p.waitForTimeout(500);
say("closing resumes the table and returns focus", (await playing(p)).length > 0 && (await p.evaluate(() => document.activeElement.dataset.id)) === "sun-crossing");
await p.click("#clips-btn");
await p.waitForTimeout(300);
say("one control holds every clip", (await playing(p)).length === 0);
await p.mouse.move(700, 880);
await snap(p, "clips-held");
await p.reload();
await p.waitForTimeout(900);
say("held clips stay held after a reload", (await playing(p)).length === 0);
await p.context().close();

p = await open("#/table");
await p.click("#fade-btn");
await p.evaluate(() => { const i = document.querySelector("#s-colour"); i.value = -0.8; i.oninput(); });
await p.waitForTimeout(500);
await snap(p, "colour-light");
say("a faded clip does not play", (await p.evaluate(() => document.querySelectorAll(".frame.dim.is-playing").length)) === 0);
await p.context().close();

p = await open("#/table", { reducedMotion: "reduce" });
say("reduced motion starts still", (await playing(p)).length === 0);
await p.hover('[data-id="sun-crossing"]');
await p.waitForTimeout(500);
say("reduced motion stays still under the pointer", (await playing(p)).length === 0);
await p.click("#clips-btn");
await p.waitForTimeout(700);
say("the owner can still ask for motion", (await playing(p)).length > 0);
await p.context().close();

p = await open("#/image/sun-crossing");
await p.focus('.names .tags .has-pop:nth-child(2) button');
await p.waitForTimeout(200);
await snap(p, "tag-reason");
await p.click("[data-edit]");
await p.click("[data-details]");
await p.waitForTimeout(500);
await snap(p, "edit-details");
await p.context().close();
for (const [n, h] of [["note-focus", "#/image/sun-crossing?note=1"], ["media-failed", "#/image/how-a-paper-lamp-is-made?media=failed"], ["cannot-play", "#/image/old-camera-tape"], ["search-none", "#/search/zebra"]]) { p = await open(h); await snap(p, n); await p.context().close(); }

for (const colorScheme of ["light", "dark"]) for (const h of ["#/table", "#/image/sun-crossing", "#/search/warm%20poster", "#/deep", "#/settings"]) {
  p = await open(h, { colorScheme });
  await p.evaluate(axe);
  const v = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.map((x) => `${x.impact} ${x.id} ${x.nodes.length} ${x.nodes[0].target}`));
  say(`axe ${colorScheme} ${h}`, !v.some((x) => /^(serious|critical)/.test(x)), v.join("; "));
  await p.context().close();
}
await browser.close();
