// Pictures of the app on the library like a real one, and of every opening case.  node scripts/m8/real-shots.mjs <out folder>
import { join } from "node:path";
import { go, launch, openApp, startApp } from "../../tests/ui/_harness.mjs";
import { fillReal } from "./library-real.mjs";

const out = process.argv[2];
const browser = await launch();
const CASES = [
  ["fresh2", { fresh: 2 }, [["table", "#/table"], ["deep", "#/deep"], ["search", "#/deep?q=chart"]], [1440, 390]],
  ["fresh0-tall", { fresh: 0, count: 200 }, [["table", "#/table"]], [1440]],
  ["fresh0-wide", { fresh: 0, count: 200, wideLead: true }, [["table", "#/table"]], [1440]],
  ["fresh1-note", { fresh: 1, count: 200, note: true }, [["table", "#/table"]], [1440, 1024, 390]],
  ["fresh9", { fresh: 9, count: 200, wideLead: true }, [["table", "#/table"]], [1440, 390]],
  ["one", { fresh: 0, count: 1 }, [["table", "#/table"]], [1440]],
];
for (const [name, opt, views, widths] of CASES) {
  let fill;
  const app = await startApp({ empty: true, extra: (d) => (fill = d) });
  await fillReal(fill, opt);
  for (const w of widths) {
    const { page, context, seen } = await openApp(browser, app, { viewport: { width: w, height: w < 600 ? 844 : 900 } });
    for (const [v, hash] of views) {
      await go(page, hash);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: join(out, `real-${name}-${v}-${w}.png`) });
    }
    if (seen.errors.length) console.log(name, w, seen.errors);
    await context.close();
  }
  await app.stop();
}
await browser.close();
