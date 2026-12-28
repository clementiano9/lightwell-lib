// UI test harness: a sandbox daemon over a demo library, and Chrome driven through playwright-core.
// Used with `node --test tests/ui/<name>.test.mjs`. Nothing here touches the real ~/Taste.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const CHROME = process.env.LW_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BUN = process.env.BUN || join(process.env.HOME ?? "", ".bun", "bin", "bun");
const BUN_BIN = existsSync(BUN) ? BUN : "bun";
// LW_TASTE=/path/to/taste runs the daemon and the CLI from a built binary instead of the sources.
const TASTE_CMD = process.env.LW_TASTE ? [process.env.LW_TASTE] : null;
export const SHOTS = join(ROOT, "ux-steps", "verification");

const freePort = () =>
  new Promise((res, rej) => {
    const s = createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch() {
  return chromium.launch({ executablePath: CHROME, headless: true });
}

// A handful of varied pictures so rows have real ratios and colours: 8 palettes x 4 ratios, built once and cached.
function baseImages() {
  const dir = join(tmpdir(), "lw-ui-thumbs-v1");
  mkdirSync(dir, { recursive: true });
  const palettes = [
    ["#2a1f2e", "#d9a066"], ["#cfe3f0", "#5a7fa0"], ["#0e0b16", "#6b6a80"], ["#f2efe9", "#c48a8f"],
    ["#ff3b6b", "#00c2ff"], ["#f2d9b8", "#c48a8f"], ["#3a2a3f", "#e8a56a"], ["#e7e2da", "#7d786f"],
  ];
  const sizes = [[420, 300], [300, 400], [320, 320], [480, 270]];
  palettes.forEach(([a, b], pi) =>
    sizes.forEach(([w, h], si) => {
      const f = join(dir, `p${pi}-s${si}.jpg`);
      if (existsSync(f)) return;
      spawnSync("magick", ["-size", `${w}x${h}`, `gradient:${a}-${b}`, "-attenuate", "0.35", "+noise", "Gaussian", "-quality", "72", f], { stdio: "ignore" });
    }),
  );
  return dir;
}

function swapThumbs(home) {
  const base = baseImages();
  const framesDir = join(home, "frames");
  let i = 0;
  for (const name of readdirSync(framesDir)) {
    if (!name.endsWith(".md")) continue;
    const id = name.replace(/\.md$/, "");
    const thumb = join(home, "assets", id, "thumb.jpg");
    if (!existsSync(thumb)) continue;
    const text = readFileSync(join(framesDir, name), "utf8");
    const theme = [...text.matchAll(/#([0-9a-f]{6})/g)].map((m) => m[1]);
    const pi = theme.length ? (parseInt(theme[0].slice(0, 2), 16) + parseInt(theme[0].slice(2, 4), 16)) % 8 : 0;
    const f = join(base, `p${pi}-s${(i++ * 7 + pi) % 4}.jpg`);
    if (existsSync(f)) copyFileSync(f, thumb);
  }
}

export async function startApp({ frames = 120, extra = null, env: extraEnv = {}, enrich = false, empty = false } = {}) {
  const root = mkdtempSync(join(process.env.LW_SANDBOX_ROOT || tmpdir(), "lw-ui-"));
  const dirs = { home: join(root, "lib"), state: join(root, "state"), cache: join(root, "cache"), logs: join(root, "logs"), fakeHome: join(root, "home") };
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });
  const port = await freePort();
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("TASTE_")) delete env[k];
  Object.assign(env, {
    TASTE_HOME: dirs.home,
    TASTE_STATE: dirs.state,
    TASTE_CACHE: dirs.cache,
    TASTE_LOGS: dirs.logs,
    TASTE_PORT: String(port),
    TASTE_APP_DIR: join(ROOT, "app"),
    FAKE_HOME: dirs.fakeHome,
    TASTE_DAEMON_LABEL: "com.lightwell.daemon.test",
    ...(enrich ? {} : { TASTE_NO_ENRICH: "1" }),
    ...extraEnv,
  });
  const [exe, ...pre] = TASTE_CMD ?? [BUN_BIN, join(ROOT, "src", "cli", "main.ts")];
  const cli = (...args) => spawnSync(exe, [...pre, ...args], { cwd: ROOT, env, encoding: "utf8" });

  if (!empty) {
    const made = spawnSync(BUN_BIN, [join(ROOT, "scripts", "make-demo-library.ts"), "--n", String(frames)], { cwd: ROOT, env, encoding: "utf8" });
    if (made.status !== 0) throw new Error(`make-demo-library failed: ${made.stderr || made.stdout}`);
    swapThumbs(dirs.home);
    // two fresh captures that stay latent (no enrichment in this sandbox)
    for (const img of ["dusk-grain.png", "rose-flat.png"]) cli("add", join(ROOT, "tests", "fixtures", "images", img), "--note", img.startsWith("dusk") ? "fresh and grainy" : "");
    writeFileSync(join(dirs.state, "config.json"), JSON.stringify({ sweep_weekday: new Date().getDay() }) + "\n");
    cli("reindex");
  }
  extra?.({ ...dirs, env, cli });

  const proc = spawn(exe, [...pre, "daemon", "run"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  proc.stdout.on("data", (c) => (logs += c));
  proc.stderr.on("data", (c) => (logs += c));
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  let up = false;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) {
        up = true;
        break;
      }
    } catch {
      /* not yet */
    }
    await sleep(60);
  }
  if (!up) {
    proc.kill();
    throw new Error(`daemon did not start: ${logs}`);
  }
  const token = readFileSync(join(dirs.state, "token"), "utf8").trim();
  const app = {
    ...dirs,
    root,
    base,
    port,
    token,
    env,
    cli,
    authUrl: `${base}/auth?t=${token}`,
    logs: () => logs,
    async api(method, path, body) {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(method !== "GET" ? { "x-lightwell": "1", "content-type": "application/json" } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, json: text ? JSON.parse(text) : null };
    },
    async kill() {
      proc.kill("SIGTERM");
      await new Promise((r) => (proc.exitCode !== null ? r() : proc.once("exit", r)));
    },
    async stop() {
      await this.kill();
      rmSync(root, { recursive: true, force: true });
    },
    frameFile(uid) {
      for (const name of readdirSync(join(dirs.home, "frames"))) {
        if (name.startsWith(".")) continue;
        const f = join(dirs.home, "frames", name);
        try {
          if (readFileSync(f, "utf8").includes(`uid: ${uid}`)) return f;
        } catch {
          /* a file the daemon moved between the listing and the read */
        }
      }
      return null;
    },
    frameText(uid) {
      const f = this.frameFile(uid);
      return f ? readFileSync(f, "utf8") : "";
    },
  };
  return app;
}

// A signed-in page. Resolves once the app has painted the first visit.
export async function openApp(browser, app, { viewport = { width: 1280, height: 900 }, colorScheme = "light", reducedMotion = "no-preference", hash = null, signedIn = true } = {}) {
  const context = await browser.newContext({ viewport, colorScheme, reducedMotion, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const seen = { hosts: new Set(), errors: [], failed: [], statuses: [] };
  page.on("request", (r) => {
    try {
      const u = new URL(r.url());
      if (/^https?:$/.test(u.protocol)) seen.hosts.add(u.host);
    } catch {
      /* data: and blob: */
    }
  });
  page.on("console", (m) => {
    if (m.type() === "error") seen.errors.push(m.text());
  });
  page.on("pageerror", (e) => seen.errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => seen.failed.push(r.url()));
  page.on("response", (r) => seen.statuses.push([r.status(), r.url()]));
  if (signedIn) {
    await page.goto(app.authUrl);
    await page.waitForSelector("html[data-ready]", { timeout: 30_000 });
    if (hash) await go(page, hash);
  }
  return { page, context, seen };
}

export async function go(page, hash) {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await page.waitForTimeout(120);
}

// The colour and light sliders lie in a panel behind their button.
export async function openDials(page) {
  if (await page.locator("#dials").isHidden()) await page.locator("#light-btn").click();
  await page.locator("[data-dial=temperature]").waitFor();
}

export async function shot(page, name) {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `app-demo-${name}.png`) });
}

export async function axeRun(page, selector = null) {
  // The app's CSP forbids an inline script tag, so axe goes in through the debugger channel instead.
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.evaluate(readFileSync(join(ROOT, "node_modules", "axe-core", "axe.min.js"), "utf8"));
  return page.evaluate(
    async (sel) => {
      const ctx = sel ? { include: [sel] } : document;
      const r = await window.axe.run(ctx, { resultTypes: ["violations"] });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")), help: v.help }));
    },
    selector,
  );
}

export const serious = (violations) => violations.filter((v) => v.impact === "serious" || v.impact === "critical");
