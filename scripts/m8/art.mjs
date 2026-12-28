// Draws the M8 demo pictures and clips (art.html) into a folder. Reused when they are already there.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { drawPhones } from "./library-real.mjs";
import { launch } from "../../tests/ui/_harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));

export async function makeArt(out) {
  mkdirSync(out, { recursive: true });
  if (existsSync(join(out, ".done"))) return out;
  const browser = await launch();
  const page = await browser.newPage();
  await page.goto(pathToFileURL(join(here, "art.html")).href);
  const { stills, clips } = await page.evaluate(() => ({ stills: window.stills, clips: window.clips }));
  for (const [name, [width, height]] of Object.entries(stills)) {
    await page.setViewportSize({ width, height });
    await page.evaluate((k) => window.still(k), name);
    await page.screenshot({ path: join(out, `${name}.png`) });
  }
  for (const [name, [, , seconds]] of Object.entries(clips)) {
    const fps = seconds > 20 ? 8 : 24;
    const n = Math.round(seconds * fps);
    const dir = mkdtempSync(join(tmpdir(), "lw-m8-"));
    for (let i = 0; i < n; i++) {
      const url = await page.evaluate(([k, t]) => window.frameAt(k, t), [name, i / n]);
      writeFileSync(join(dir, `${String(i).padStart(5, "0")}.jpg`), Buffer.from(url.split(",")[1], "base64"));
    }
    const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(fps), "-i", join(dir, "%05d.jpg"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "22", "-movflags", "+faststart", join(out, `${name}.mp4`)]);
    if (r.status !== 0) throw new Error(String(r.stderr));
    rmSync(dir, { recursive: true, force: true });
  }
  // A clip no browser plays: MPEG-4 Part 2 in AVI.
  spawnSync("ffmpeg", ["-v", "error", "-y", "-i", join(out, "rings.mp4"), "-c:v", "mpeg4", "-q:v", "6", join(out, "old-camera.avi")]);
  await browser.close();
  await drawPhones(join(out, "phones"));
  writeFileSync(join(out, ".done"), "");
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await makeArt(process.argv[2] ?? join(tmpdir(), "lw-m8-art")));
