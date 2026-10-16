import { readdirSync, existsSync } from "node:fs";
import { join, resolve, extname } from "node:path";

const root = resolve(import.meta.dir, "..");
const bin = process.env.LIGHTWELL_VISION ?? join(root, "dist", "lightwell-vision");
const dir = process.argv[2] ?? `${process.env.HOME}/ai-projects/design-inspirations`;
const LIMIT_MS = 1500;
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".avif", ".webp", ".heic", ".gif", ".tiff"]);

if (!existsSync(bin)) {
  console.error(`missing ${bin}; run scripts/build-swift.sh`);
  process.exit(1);
}

const files = readdirSync(dir)
  .filter((name) => IMAGE_EXT.has(extname(name).toLowerCase()))
  .sort()
  .map((name) => join(dir, name));
const skipped = readdirSync(dir).length - files.length;

async function timed(args: string[]): Promise<{ ms: number; code: number; out: string }> {
  const start = performance.now();
  const proc = Bun.spawn([bin, ...args], { stdout: "pipe", stderr: "pipe" });
  const out = await new Response(proc.stdout).text();
  const code = await proc.exited;
  return { ms: performance.now() - start, code, out };
}

function pct(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

const samples: Record<string, number[]> = { ocr: [], classify: [], featureprint: [], "embed-text": [] };
const perImage: number[] = [];
const failures: string[] = [];
let withText = 0;

await timed(["version"]);

for (const file of files) {
  let total = 0;
  for (const sub of ["ocr", "classify", "featureprint"]) {
    const r = await timed([sub, file]);
    if (r.code !== 0) failures.push(`${sub} exit ${r.code}: ${file}`);
    if (sub === "ocr" && r.code === 0 && JSON.parse(r.out).text.trim().length > 0) withText++;
    samples[sub].push(r.ms);
    total += r.ms;
  }
  perImage.push(total);
}

for (const text of ["warm dusk light", "dusty rose card with grain", "a quiet game menu at dusk", "cosmos wordmark"]) {
  for (let i = 0; i < 5; i++) {
    const r = await timed(["embed-text", text]);
    if (r.code !== 0) failures.push(`embed-text exit ${r.code}`);
    samples["embed-text"].push(r.ms);
  }
}

console.log(`images=${files.length} skipped_non_image=${skipped} ocr_with_text=${withText}`);
for (const [sub, values] of Object.entries(samples)) {
  console.log(`${sub} n=${values.length} p50_ms=${pct(values, 50).toFixed(0)} p95_ms=${pct(values, 95).toFixed(0)} max_ms=${Math.max(...values).toFixed(0)}`);
}
const p50 = pct(perImage, 50);
console.log(`per_image_sum p50_ms=${p50.toFixed(0)} p95_ms=${pct(perImage, 95).toFixed(0)}`);
for (const f of failures) console.log(`FAIL ${f}`);

const pass = failures.length === 0 && p50 < LIMIT_MS;
console.log(`vision_p50_ms=${p50.toFixed(0)} ${pass ? "PASS" : "FAIL"} (n < ${LIMIT_MS}, ocr+classify+featureprint)`);
process.exit(pass ? 0 : 1);
