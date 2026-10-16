import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { bundledResource } from "./bundle.ts";
import { CliError, EXIT } from "./errors.ts";
import { readStrip } from "./edit.ts";
import { parseFrameText } from "./frame.ts";
import { listFrameFiles } from "./library.ts";
import { framesDir, type Paths } from "./paths.ts";
import { splitStripBody } from "./strips.ts";

export interface PageResult {
  out: string;
  strip: string;
  frames: number;
  files: number;
}

interface Member {
  id: string;
  title: string;
  type: string;
  mood: string[];
  summary: string;
  captured_at: string;
  image: string | null;
}

const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// The bundled type, when the web app folder can be found next to the binary or in the checkout; the page falls back to system faces otherwise.
export function findFonts(execPath: string = process.execPath): string | null {
  const here = dirname(execPath);
  for (const c of [process.env.TASTE_APP_DIR, bundledResource("app", execPath), join(here, "..", "app"), join(here, "app"), join(import.meta.dir, "..", "..", "app")]) {
    if (c && existsSync(join(c, "fonts", "newsreader-latin-standard-normal.woff2"))) return join(c, "fonts");
  }
  return null;
}

const FONT_FILES = ["newsreader-latin-standard-normal.woff2", "newsreader-latin-standard-italic.woff2", "commissioner-latin-wght-normal.woff2"];

function parsePatch(block: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!block) return out;
  for (const line of block.split("\n")) {
    const m = /^(palette|mood|type|avoid):\s*(.+)$/.exec(line.trim());
    if (m) out[m[1]!] = m[2]!.trim();
  }
  return out;
}

const STYLE = (fonts: boolean) => `
${fonts ? `@font-face{font-family:"Newsreader";src:url("fonts/newsreader-latin-standard-normal.woff2") format("woff2");font-weight:200 800;font-style:normal;font-display:swap}
@font-face{font-family:"Newsreader";src:url("fonts/newsreader-latin-standard-italic.woff2") format("woff2");font-weight:200 800;font-style:italic;font-display:swap}
@font-face{font-family:"Commissioner";src:url("fonts/commissioner-latin-wght-normal.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}` : ""}
:root{color-scheme:light dark;--paper:#F1E6DF;--glass:#F8F0EB;--rule:#DBCDC4;--ink:#2C2624;--ink2:#5F5450;--ink3:#695D59;--pencil:#4A5A6A;--latent:#D1C5BD;--live:#3B5675}
@media (prefers-color-scheme:dark){:root{--paper:#231F1C;--glass:#2A2521;--rule:#3B342E;--ink:#EDE4D6;--ink2:#B9AE9F;--ink3:#9E9384;--pencil:#A9B6C2;--latent:#4A423B;--live:#8FAAC9}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:15px/23px "Commissioner",-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:1120px;margin:0 auto;padding:64px 24px 96px}
h1{margin:0 0 12px;font:300 40px/44px "Newsreader","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;text-wrap:balance}
.note{margin:0 0 12px;max-width:62ch;font:italic 400 17px/26px "Newsreader","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;color:var(--pencil)}
.why{margin:0 0 32px;color:var(--ink2)}
.guide{display:grid;grid-template-columns:72px 1fr;gap:8px 16px;margin:0 0 48px;padding-top:16px;border-top:1px solid var(--rule);font-size:12px;line-height:16px;color:var(--ink2)}
.guide b{font-weight:500;color:var(--ink3)}
.pal{display:flex;flex-wrap:wrap;gap:4px 16px}
.pal span{display:inline-flex;align-items:center;gap:6px}
.pal i{width:12px;height:12px;border-radius:2px;box-shadow:inset 0 0 0 1px rgba(44,38,36,.12)}
.grid{display:flex;flex-wrap:wrap;gap:32px 12px;align-items:flex-start;margin:0;padding:0;list-style:none}
figure{margin:0}
figure img,.matte{display:block;height:220px;width:auto;max-width:100%;border-radius:2px;box-shadow:0 1px 0 rgba(44,38,36,.06),0 0 0 1px rgba(44,38,36,.05)}
.matte{display:flex;align-items:flex-end;padding:12px;min-width:160px;background:var(--latent);font:300 17px/22px "Newsreader",Georgia,serif;color:var(--ink)}
figcaption{margin-top:6px;font-size:12px;line-height:16px;color:var(--ink3);max-width:28ch}
footer{margin-top:64px;padding-top:16px;border-top:1px solid var(--rule);font-size:12px;line-height:16px;color:var(--ink3)}
@media (max-width:600px){main{padding:40px 16px 64px}figure img,.matte{height:160px}}
`;

// A static, read-only page for one group: its words, its style guide and its thumbnails. No script, no network, nothing else.
export function exportStripPage(paths: Paths, opts: { strip: string; out?: string; cwd?: string; now?: Date }): PageResult {
  const strip = readStrip(paths, opts.strip);
  if (!strip) throw new CliError(EXIT.notFound, `no group named '${opts.strip}'`);
  const out = resolve(opts.cwd ?? process.cwd(), opts.out ?? `${opts.strip}-page`);
  if (existsSync(out) && (!statSync(out).isDirectory() || readdirSync(out).length > 0)) throw new CliError(EXIT.conflict, `${out} already exists and is not empty`);
  const now = opts.now ?? new Date();

  const members: Member[] = [];
  for (const name of listFrameFiles(paths)) {
    let fm;
    try {
      fm = parseFrameText(readFileSync(join(framesDir(paths), name), "utf8")).fm;
    } catch {
      continue;
    }
    if (!Array.isArray(fm.strips) || !fm.strips.includes(opts.strip)) continue;
    const thumb = typeof fm.assets?.thumb === "string" ? join(paths.library, fm.assets.thumb) : null;
    members.push({
      id: name.replace(/\.md$/, ""),
      title: String(fm.title ?? "untitled"),
      type: String(fm.type ?? ""),
      mood: Array.isArray(fm.mood) ? fm.mood.map(String) : [],
      summary: typeof fm.summary === "string" ? fm.summary : "",
      captured_at: String(fm.captured_at ?? ""),
      image: thumb && existsSync(thumb) ? thumb : null,
    });
  }
  members.sort((a, b) => (a.captured_at < b.captured_at ? -1 : a.captured_at > b.captured_at ? 1 : 0));

  mkdirSync(join(out, "images"), { recursive: true });
  let files = 0;
  const figures: string[] = [];
  for (const m of members) {
    const caption = [m.title, m.mood.join(", ")].filter(Boolean).map(esc).join(" &middot; ");
    if (m.image) {
      const rel = `images/${m.id}${extname(m.image).toLowerCase() || ".jpg"}`;
      copyFileSync(m.image, join(out, rel));
      files++;
      figures.push(`<li><figure><img src="${esc(rel)}" alt="${esc([m.title, m.mood.join(", "), m.summary].filter(Boolean).join(". "))}" loading="lazy"><figcaption>${caption}</figcaption></figure></li>`);
    } else {
      figures.push(`<li><figure><div class="matte" role="img" aria-label="${esc(m.title)}">${esc(m.title)}</div><figcaption>${caption}</figcaption></figure></li>`);
    }
  }

  const fontsDir = findFonts();
  if (fontsDir) {
    mkdirSync(join(out, "fonts"), { recursive: true });
    for (const f of FONT_FILES) {
      if (existsSync(join(fontsDir, f))) {
        copyFileSync(join(fontsDir, f), join(out, "fonts", f));
        files++;
      }
    }
  }

  const { intro, patch } = splitStripBody(strip.body);
  const guide = parsePatch(patch);
  const rows: string[] = [];
  if (guide.palette) {
    const hexes = guide.palette.split(/\s+/).filter((h) => /^#[0-9a-fA-F]{6}$/.test(h));
    rows.push(`<b>palette</b><span class="pal">${hexes.map((h) => `<span><i style="background:${esc(h)}"></i>${esc(h.slice(1).toLowerCase())}</span>`).join("")}</span>`);
  }
  if (guide.mood) rows.push(`<b>mood</b><span>${esc(guide.mood)}</span>`);
  if (guide.type) rows.push(`<b>type</b><span>${esc(guide.type)}</span>`);
  if (guide.avoid) rows.push(`<b>avoid</b><span>${esc(guide.avoid)}</span>`);
  const title = String(strip.fm.title ?? opts.strip);
  const fixer = typeof strip.fm.fixer === "string" ? strip.fm.fixer : "";

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${STYLE(Boolean(fontsDir))}</style>
</head>
<body>
<main>
<h1>${esc(title)}</h1>
${intro ? `<p class="note">${esc(intro)}</p>` : ""}
${fixer ? `<p class="why">${esc(fixer)}</p>` : ""}
${rows.length ? `<div class="guide">${rows.join("")}</div>` : ""}
<ul class="grid">
${figures.join("\n")}
</ul>
<footer>Thumbnails only; the originals stay in the library. Kept with Lightwell, page made ${esc(now.toISOString().slice(0, 10))}.</footer>
</main>
</body>
</html>
`;
  writeFileSync(join(out, "index.html"), html);
  files++;
  return { out, strip: opts.strip, frames: members.length, files };
}
