// Shared pieces for the extension end to end test: Chrome for Testing with the unpacked extension, the real native
// host installed through `taste install chrome`, a sandbox library, and a small page served on 127.0.0.1.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const TASTE = join(ROOT, "dist", "taste");

export function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const base = join(process.env.HOME, ".cache", "chrome-for-testing", "chrome");
  if (!existsSync(base)) return null;
  for (const v of readdirSync(base).sort().reverse()) {
    const p = join(base, v, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing");
    if (existsSync(p)) return p;
  }
  return null;
}

export function sandboxDirs() {
  const root = mkdtempSync(join(tmpdir(), "lw-ext-e2e-"));
  const d = { root, lib: join(root, "lib"), state: join(root, "state"), cache: join(root, "cache"), logs: join(root, "logs"), home: join(root, "home"), profile: join(root, "profile") };
  for (const k of ["lib", "state", "cache", "logs", "home", "profile"]) mkdirSync(d[k], { recursive: true });
  d.env = { TASTE_HOME: d.lib, TASTE_STATE: d.state, TASTE_CACHE: d.cache, TASTE_LOGS: d.logs, TASTE_PORT: "47998", TASTE_BIN: TASTE };
  d.cleanup = () => rmSync(root, { recursive: true, force: true });
  return d;
}

export function taste(d, args) {
  const p = spawnSync(TASTE, args, { env: { ...process.env, ...d.env }, encoding: "utf8" });
  return { code: p.status, stdout: p.stdout, stderr: p.stderr };
}

// A copy of the extension for the test. The shipped manifest has no host access (a keep needs a user gesture to read or draw
// on a page, and automation cannot give one), so the copy adds <all_urls> (captureVisibleTab accepts nothing narrower) to let background.js run its whole path.
export function testExtension(d, { hostAccess }) {
  const dir = join(d.root, hostAccess ? "ext-with-host-access" : "ext-shipped");
  cpSync(join(ROOT, "extension"), dir, { recursive: true });
  if (hostAccess) {
    const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    m.host_permissions = ["<all_urls>"];
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(m, null, 2));
  }
  return dir;
}

export function installHost(d) {
  const dir = join(d.profile, "NativeMessagingHosts");
  const r = taste(d, ["install", "chrome", "--home", d.home, "--manifest-dir", dir, "--bin", TASTE, "--json"]);
  if (r.code !== 0) throw new Error(`install chrome failed: ${r.stderr}`);
  taste(d, ["version"]); // a freshly built binary pays macOS's one-off checks on its first run
  return { dir, file: join(dir, "com.lightwell.taste.json"), report: JSON.parse(r.stdout) };
}

export async function launch(d, extDir, { headless = true, extraArgs = [] } = {}) {
  const exe = chromePath();
  if (!exe) throw new Error("Chrome for Testing is not installed (bunx @puppeteer/browsers install chrome@stable --path ~/.cache/chrome-for-testing)");
  const context = await chromium.launchPersistentContext(d.profile, {
    executablePath: exe,
    headless,
    env: { ...process.env, ...d.env },
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, "--no-first-run", "--no-default-browser-check", ...extraArgs],
    viewport: { width: 900, height: 700 },
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15000 }));
  const extId = new URL(worker.url()).host;
  return { context, worker, extId };
}

export async function fixtureServer() {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
  const server = createServer((req, res) => {
    if (req.url?.startsWith("/dusk.png")) return void res.writeHead(200, { "content-type": "image/png" }).end(png);
    const n = new URL(req.url, "http://x").searchParams.get("n") ?? "0";
    res.writeHead(200, { "content-type": "text/html" }).end(
      `<!doctype html><title>Dusk Poster ${n}</title><meta property="og:image" content="/dusk.png">
       <body style="margin:0;background:linear-gradient(#d9a066,#2a1f2e);color:#fff;font:24px sans-serif">
       <h1 id="h">Warm dusk, grainy light</h1><p id="sel">grain on the sky above the harbour</p>
       <img id="img" src="/dusk.png" width="120" height="120"><a id="lnk" href="https://example.org/essay">an essay</a>
       <video id="vid" src="/clip.mp4" width="160" height="90"></video>`,
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { port: server.address().port, url: (n = 0) => `http://127.0.0.1:${server.address().port}/?n=${n}`, close: () => new Promise((r) => server.close(r)) };
}

export function framesOf(d) {
  const dir = join(d.lib, "frames");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const text = readFileSync(join(dir, f), "utf8");
      const get = (k) => new RegExp(`^${k}: (.*)$`, "m").exec(text)?.[1]?.replace(/^"|"$/g, "") ?? null;
      const flow = (re) => {
        const m = re.exec(text);
        const v = m ? (m[1] ?? m[2] ?? "").trim() : null;
        return v === "" || v === "null" ? null : v;
      };
      return {
        file: f,
        text,
        via: get("captured_via"),
        type: get("type"),
        url: flow(/source: \{url: (?:"([^"]*)"|([^,}]*))/),
        title: get("title"),
        note: get("note"),
        thumb: flow(/thumb: (?:"([^"]*)"|([^,}]*))/),
      };
    });
}

export async function waitFor(fn, { timeout = 3000, every = 15 } = {}) {
  const t0 = performance.now();
  for (;;) {
    const v = fn();
    if (v) return { value: v, ms: performance.now() - t0 };
    if (performance.now() - t0 > timeout) return { value: null, ms: performance.now() - t0 };
    await new Promise((r) => setTimeout(r, every));
  }
}

export const percentile = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)] ?? 0;

// Chrome for Testing started without Playwright and without any debugger attached to the service worker, so Chrome's own
// idle timer can stop it. Pages are reached over the DevTools websocket; the worker is only watched through /json/list.
export async function rawChrome(d, extDir, port, extId) {
  const proc = spawn(chromePath(), [`--user-data-dir=${d.profile}`, `--remote-debugging-port=${port}`, "--headless=new", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--password-store=basic", `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, "about:blank"], {
    env: { ...process.env, ...d.env },
    stdio: "ignore",
  });
  const list = async () => await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const t0 = performance.now();
  for (;;) {
    try {
      if ((await list()).some((t) => t.type === "service_worker" && t.url.includes(extId))) break;
    } catch {
      /* not listening yet */
    }
    if (performance.now() - t0 > 20000) throw new Error("Chrome for Testing did not start");
    await new Promise((r) => setTimeout(r, 100));
  }
  const worker = () => list().then((l) => l.find((t) => t.type === "service_worker" && t.url.includes(extId)) ?? null);
  async function evaluate(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
    const reply = await new Promise((resolve) => {
      ws.onmessage = (m) => {
        const msg = JSON.parse(m.data);
        if (msg.id === 1) resolve(msg);
      };
      ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    ws.close();
    if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? "evaluate failed");
    return reply.result?.result?.value;
  }
  const open = async (url) => await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
  return { port, list, worker, evaluate, open, kill: () => proc.kill("SIGKILL") };
}
