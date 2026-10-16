// M3-T0: app/tokens.css must be the Step 7 token file byte for byte, the bundled fonts must be the Step 7 fonts,
// and nothing under app/ may name a banned typeface or reach for a CDN.
// Type roles: tokens.css holds at most nine roles (a --text-* token and its --tracking-* token), every size sits on the 1.125 ladder,
// and nothing under app/ outside tokens.css sets a literal font size, line height, family, weight, style, tracking or uppercase.
// Only app/type.css may set font, letter-spacing or text-transform, and only from a role token.
// One named exception: `.loupe-side .note-input` may set the title role in italic (EXCEPTION below). Any other italic fails.
//   bun scripts/tokens-check.ts                 verify (prints `tokens PASS source=step-7`)
//   bun scripts/tokens-check.ts --write         regenerate app/tokens.css and copy the fonts from ux-steps/
//   bun scripts/tokens-check.ts --app <dir>     verify another copy of app/ (the UI test uses this to prove the check can fail)
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";

const ROOT = resolve(dirname(import.meta.path), "..");
const SOURCE = join(ROOT, "ux-steps", "design-tokens.css");
const STEP7 = join(ROOT, "ux-steps", "step-7-visual.md");
const appArg = process.argv.indexOf("--app");
const APP = appArg >= 0 ? resolve(process.argv[appArg + 1] ?? "") : join(ROOT, "app");
const TOKENS = join(APP, "tokens.css");
const FONTS_SRC = join(ROOT, "ux-steps", "fonts");
const FONTS_APP = join(APP, "fonts");

const HEADER = `/* Source log. Copied verbatim from ux-steps/design-tokens.css (Step 7, revised after gate 2, 2026-10-01).
   Everything after this comment is byte-identical to that file; scripts/tokens-check.ts fails if it is not.
   Fonts live in ./fonts and are copies of ux-steps/fonts (OFL 1.1, checked by hash). App-only values are in base.css. */
`;

const BANNED = /space grotesk|instrument serif|geist|syne|fraunces|\binter\b|dm sans|satoshi|general sans|cabinet grotesk|bricolage|plus jakarta|manrope|playfair|poppins|roboto/i;
const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const fails: string[] = [];
const fail = (m: string) => fails.push(m);

if (process.argv.includes("--write")) {
  mkdirSync(FONTS_APP, { recursive: true });
  writeFileSync(TOKENS, HEADER + readFileSync(SOURCE, "utf8"));
  for (const f of readdirSync(FONTS_SRC)) if (f.endsWith(".woff2")) copyFileSync(join(FONTS_SRC, f), join(FONTS_APP, f));
}

const placeholder = /run this step to fill in/.test(readFileSync(STEP7, "utf8"));
const source = placeholder ? "placeholder" : "step-7";
if (placeholder) fail("step-7-visual.md still says to run the step; the app would have to use PRD placeholders");

if (!existsSync(TOKENS)) fail("app/tokens.css is missing");
else {
  const have = readFileSync(TOKENS, "utf8");
  const want = HEADER + readFileSync(SOURCE, "utf8");
  if (have !== want) fail("app/tokens.css differs from ux-steps/design-tokens.css (run with --write to regenerate)");
  for (const m of have.matchAll(/url\("([^"]+\.woff2)"\)/g)) {
    const rel = m[1]!;
    if (/^[a-z]+:/i.test(rel)) fail(`font ${rel} is not a local file`);
    else if (!existsSync(join(APP, rel))) fail(`font file ${rel} is missing from app/`);
    else if (sha(join(APP, rel)) !== sha(join(ROOT, "ux-steps", rel))) fail(`font ${rel} differs from ux-steps/${rel}`);
  }
}

if (existsSync(APP)) {
  for (const f of walk(APP)) {
    if (/\.(woff2?|png|jpe?g|ico)$/i.test(f)) continue;
    const text = readFileSync(f, "utf8");
    const rel = f.slice(ROOT.length + 1);
    const b = BANNED.exec(text);
    if (b) fail(`${rel}: names a banned typeface (${b[0]})`);
    const urls = [...text.matchAll(/https?:\/\/[^\s"'`)<>]+/g)].map((m) => m[0]).filter((u) => !/^https?:\/\/www\.w3\.org\//.test(u) && !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u));
    if (urls.length) fail(`${rel}: external URL ${urls[0]}`);
  }
}

// ---- type roles ----
const MAX_ROLES = 9;
const LADDER_BASE = 12;
const LADDER_STEP = 1.125;
const LADDER_SLACK = 1.5;
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const EXCEPTION = { selector: ".loupe-side .note-input", font: "italic var(--text-title)", tracking: "var(--tracking-title)" };
let exceptions = 0;

type Role = { name: string; italic: boolean; weight: number; size: number; line: number; family: string };
const roles: Role[] = [];
if (existsSync(TOKENS)) {
  const css = stripComments(readFileSync(TOKENS, "utf8"));
  for (const m of css.matchAll(/--text-([a-z]+):\s*(italic )?(\d{3}) (\d+)px\/(\d+)px var\(--font-(voice|chrome)\);/g)) {
    roles.push({ name: m[1]!, italic: Boolean(m[2]), weight: Number(m[3]), size: Number(m[4]), line: Number(m[5]), family: m[6]! });
  }
  const declared = [...css.matchAll(/--text-([a-z]+):/g)].map((m) => m[1]!);
  if (declared.length !== roles.length) fail(`tokens.css: a --text-* token is not "weight size/line family" (${declared.filter((d) => !roles.some((r) => r.name === d)).join(", ")})`);
  if (roles.length > MAX_ROLES) fail(`tokens.css: ${roles.length} type roles, at most ${MAX_ROLES}`);
  const tracking = new Map([...css.matchAll(/--tracking-([a-z]+):\s*(-?[\d.]+em)\s*;/g)].map((m) => [m[1]!, m[2]!]));
  for (const r of roles) {
    if (!tracking.has(r.name)) fail(`tokens.css: role ${r.name} has no --tracking-${r.name}`);
    if (r.italic && r.name !== "note") fail(`tokens.css: role ${r.name} is italic, only note may be`);
    const rung = Math.round(Math.log(r.size / LADDER_BASE) / Math.log(LADDER_STEP));
    const want = LADDER_BASE * LADDER_STEP ** rung;
    if (Math.abs(r.size - want) > LADDER_SLACK) fail(`tokens.css: role ${r.name} is ${r.size}px, the nearest rung of the ${LADDER_STEP} ladder is ${want.toFixed(1)}px`);
    const twin = roles.find((o) => o !== r && o.italic === r.italic && o.weight === r.weight && o.size === r.size && o.line === r.line && o.family === r.family);
    if (twin && r.name < twin.name) fail(`tokens.css: roles ${r.name} and ${twin.name} are the same type`);
  }
  for (const k of tracking.keys()) if (!roles.some((r) => r.name === k)) fail(`tokens.css: --tracking-${k} belongs to no role`);
}
const roleNames = new Set(roles.map((r) => r.name));

const DECL = /(?<![\w-])(font|font-size|font-family|font-weight|font-style|line-height|letter-spacing|text-transform)\s*:\s*([^;{}]+)/g;
let cssFiles = 0;
if (existsSync(APP)) {
  for (const f of walk(APP)) {
    const rel = f.slice(APP.length + 1);
    if (/\.(woff2?|png|jpe?g|ico)$/i.test(f) || rel === "tokens.css") continue;
    const text = stripComments(readFileSync(f, "utf8"));
    if (/var\(--font-terminal\)/.test(text)) fail(`app/${rel}: uses the terminal mono, the app never does`);
    if (f.endsWith(".css")) {
      cssFiles++;
      for (const m of text.matchAll(DECL)) {
        const prop = m[1]!;
        const value = m[2]!.trim();
        const here = `app/${rel}: ${prop}: ${value}`;
        const isType = rel === "type.css";
        if (value === "inherit") continue;
        if (prop === "font") {
          if (isType && value === EXCEPTION.font) continue;
          const role = /^var\(--text-([a-z]+)\)$/.exec(value)?.[1];
          if (!role || !roleNames.has(role)) fail(`${here} is not a type role token`);
          else if (!isType) fail(`${here} belongs in type.css`);
        } else if (prop === "letter-spacing") {
          const role = /^var\(--tracking-([a-z]+)\)$/.exec(value)?.[1];
          if (!role || !roleNames.has(role)) fail(`${here} is not a tracking token`);
          else if (!isType) fail(`${here} belongs in type.css`);
        } else if (prop === "text-transform") {
          if (!isType || !/^(none|lowercase)$/.test(value)) fail(`${here}: only type.css may set none or lowercase, nothing is uppercase`);
        } else fail(`${here} is a literal; use a role from type.css`);
      }
      if (rel === "type.css") {
        for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
          const selector = m[1]!.trim();
          const font = /(?<![\w-])font\s*:\s*([^;]+)/.exec(m[2]!)?.[1]?.trim();
          if (!font || !/\bitalic\b/.test(font)) continue;
          const spacing = /letter-spacing\s*:\s*([^;]+)/.exec(m[2]!)?.[1]?.trim();
          if (selector === EXCEPTION.selector && font === EXCEPTION.font && spacing === EXCEPTION.tracking) exceptions++;
          else fail(`app/type.css: ${selector} sets italic (font: ${font}); only ${EXCEPTION.selector} may, as font: ${EXCEPTION.font} with letter-spacing: ${EXCEPTION.tracking}`);
        }
        if (exceptions > 1) fail(`app/type.css: the italic title exception is set ${exceptions} times, at most once`);
        for (const m of text.matchAll(/\{([^{}]*)\}/g)) {
          const role = /(?<![\w-])font\s*:\s*var\(--text-([a-z]+)\)/.exec(m[1]!)?.[1];
          if (role && !new RegExp(`letter-spacing\\s*:\\s*var\\(--tracking-${role}\\)`).test(m[1]!)) fail(`app/type.css: a ${role} rule has no --tracking-${role}`);
        }
        for (const r of roles) if (!text.includes(`var(--text-${r.name})`)) fail(`app/type.css: role ${r.name} is defined and never used`);
      }
    } else {
      const bad = /\b(fontSize|lineHeight|letterSpacing|fontFamily|fontWeight|fontStyle|textTransform)\b|(font-size|line-height|letter-spacing|font-family|font-weight|font-style|text-transform)\s*[:=]|<text[\s>]/.exec(text);
      if (bad) fail(`app/${rel}: sets type inline (${bad[0].trim()}); give the element a role in type.css`);
    }
  }
}

if (fails.length) {
  for (const m of fails) console.error(`tokens FAIL: ${m}`);
  process.exit(1);
}
console.log(`type PASS roles=${roles.length} css=${cssFiles} exceptions=${exceptions}`);
console.log(`tokens PASS source=${source}`);
