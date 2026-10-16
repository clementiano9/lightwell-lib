// Fills the library at $TASTE_HOME with synthetic, already developed frames (palette, mood, tags, notes, three pinned groups).
//   bun scripts/make-demo-library.ts --n 60 [--seed 7]
// Meant for a sandbox: `. scripts/sandbox.sh && bun scripts/make-demo-library.ts --n 60`.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openDb } from "../src/cache/db.ts";
import { syncCache } from "../src/cache/indexer.ts";
import { serializeFrame } from "../src/core/frame.ts";
import { stringifyDoc } from "../src/core/frontmatter.ts";
import { copyFileFast } from "../src/core/fsutil.ts";
import { isoLocal, makeId, slugify, ulid } from "../src/core/ids.ts";
import { writeIndex } from "../src/core/index-md.ts";
import { ensureLibrary } from "../src/core/library.ts";
import { writeLibraryPatch } from "../src/core/patch.ts";
import { resolvePaths } from "../src/core/paths.ts";
import { STRIP_KEY_ORDER, type FM } from "../src/core/schema.ts";
import { writeStripPatches } from "../src/core/strips.ts";

const argv = process.argv.slice(2);
const arg = (name: string, def: number) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? def : Number(argv[i + 1]);
};
const n = arg("n", 60);
const seed = arg("seed", 7);

function rng(s: number): () => number {
  let a = s >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(seed);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
const some = <T>(xs: readonly T[], k: number): T[] => {
  const pool = [...xs];
  const out: T[] = [];
  while (out.length < k && pool.length) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]!);
  return out;
};

const THEMES: Array<{ mood: string[]; palette: string[]; light: [number, number, number, number] }> = [
  { mood: ["grainy", "dusk", "warm"], palette: ["#2a1f2e", "#7a4b5c", "#d9a066", "#f2d9b8", "#4b3a5e"], light: [0.71, 0.38, 0.52, 0.41] },
  { mood: ["cool", "clean"], palette: ["#cfe3f0", "#5a7fa0", "#ffffff", "#1c2b38"], light: [0.28, 0.78, 0.05, 0.22] },
  { mood: ["night", "muted"], palette: ["#0e0b16", "#2b2740", "#6b6a80", "#c9c6d6"], light: [0.4, 0.12, 0.2, 0.15] },
  { mood: ["bright", "soft"], palette: ["#f2efe9", "#d8d2c8", "#c48a8f", "#ffffff"], light: [0.58, 0.86, 0.08, 0.18] },
  { mood: ["vivid", "bright"], palette: ["#ff3b6b", "#00c2ff", "#ffe14d", "#ffffff"], light: [0.5, 0.7, 0.1, 0.8] },
  { mood: ["warm", "soft"], palette: ["#f2d9b8", "#d9a066", "#c48a8f", "#fff8ee"], light: [0.74, 0.74, 0.14, 0.3] },
  { mood: ["dusk", "warm"], palette: ["#3a2a3f", "#b0607a", "#e8a56a", "#f6dcc0"], light: [0.66, 0.42, 0.3, 0.44] },
  { mood: ["muted", "soft"], palette: ["#e7e2da", "#b9b2a6", "#7d786f", "#2f2d29"], light: [0.5, 0.7, 0.1, 0.1] },
];
const BRANDS = ["Cosmos", "Anchor", "Pantone Studio", "The Little Fox", "Zip", "Pool", "Fabulous", "WLPPR", "Linear", "Arc", "Things", "Bear", "Craft", "Notion", "Figma", "Spotify", "Headspace", "Duolingo", "Airbnb", "Monzo", "Teenage Engineering", "Rams", "Poolsuite", "Flighty"];
const SCREENS = ["home", "onboarding", "paywall", "settings", "tips", "profile", "search", "empty state", "chat", "checkout", "landing hero", "poster", "wordmark", "icon set", "dashboard", "menu", "map", "player"];
const TAGS = ["card", "wordmark", "onboarding", "landing", "hero", "poster", "icon", "dashboard", "illustration", "polygon", "gradient", "typography", "serif", "grotesque", "photo", "game", "menu", "mockup", "paywall", "chat", "empty state", "settings", "checkout", "map", "beat tape", "tape"];
const NOTES = [
  "Quiet white ground, imagery doing the talking, one bold grotesque wordmark.",
  "Large single-image cards, muted dusty rose, white heavy sans.",
  "Grain, dusk light, soft polygon shapes, warm gradient.",
  "Love the spacing between the cards.",
  "The way the hero image bleeds off the edge.",
  "Condensed serif headline against a flat photo.",
  "Good use of a single accent colour.",
];

const paths = resolvePaths();
ensureLibrary(paths);
const base = Date.now();
const thumbSrc = join(paths.cache, "demo-thumb.jpg");
mkdirSync(paths.cache, { recursive: true });
const jpeg = Bun.spawnSync(["magick", "-size", "96x64", "gradient:#d9a066-#2a1f2e", "-quality", "60", thumbSrc], { stdout: "ignore", stderr: "ignore" });
const haveThumb = jpeg.exitCode === 0;

// Three pinned groups, each with the frames whose look or tags fit it; membership lives in the frames.
interface Made {
  uid: string;
  themeIdx: number;
  tags: string[];
}
const GROUPS = [
  { slug: "dusk-and-grain", title: "dusk and grain", fixer: "grain, dusk light, warm gradient", match: (m: Made) => [0, 6].includes(m.themeIdx) },
  { slug: "quiet-cards", title: "quiet cards", fixer: "muted, soft, single-image cards", match: (m: Made) => [1, 3, 7].includes(m.themeIdx) && m.tags.includes("card") },
  { slug: "bold-type", title: "bold type", fixer: "one grotesque wordmark, heavy sans", match: (m: Made) => m.tags.includes("wordmark") || m.tags.includes("typography") },
];

const made: Made[] = [];
for (let i = 0; i < n; i++) {
  const themeIdx = Math.floor(rand() * THEMES.length);
  const theme = THEMES[themeIdx]!;
  const when = new Date(base - Math.floor(rand() * 120 * 86_400_000) - 3_600_000 * (i % 24));
  const title = `${pick(BRANDS)} ${pick(SCREENS)}`;
  const tags = some(TAGS, 2 + Math.floor(rand() * 3));
  const ownerTags = rand() < 0.2 ? tags.slice(0, 1) : [];
  const id = makeId(when, slugify(title) || "frame", () => false) + `-${i}`;
  const uid = ulid(when.getTime());
  const note = rand() < 0.25 ? pick(NOTES) : undefined;
  const fm: FM = {
    lightwell: 1,
    uid,
    title,
    title_by: "auto",
    type: rand() < 0.85 ? "screenshot" : "page",
    state: "fixed",
    captured_at: isoLocal(when),
    captured_via: "import",
    source: { url: null, app: pick(BRANDS), context: null },
  };
  if (note) fm.note = note;
  if (haveThumb) fm.assets = { original: null, thumb: `assets/${id}/thumb.jpg`, extra: [], full_media: false };
  fm.palette = theme.palette;
  fm.palette_names = theme.palette.map((_, k) => ["aubergine", "dusty plum", "ochre", "sand", "slate violet", "ink"][k] ?? "grey");
  fm.light = { temperature: theme.light[0], brightness: theme.light[1], grain: theme.light[2], saturation: theme.light[3] };
  fm.mood = theme.mood;
  fm.tags = tags;
  if (ownerTags.length) fm.tags_owner = ownerTags;
  const groups = GROUPS.filter((g) => g.match({ uid, themeIdx, tags })).map((g) => g.slug);
  if (groups.length) fm.strips = groups;
  fm.summary = `Screenshot; ${theme.mood.join(", ")} palette.`;
  fm.cloud = "off";
  fm.enrich = { version: 1, done: true, stages: { meta: "ok", thumb: haveThumb ? "ok" : "skip:missing-magick", palette: "ok", tags: "ok", summary: "ok" } };
  fm.feedback = { used: rand() < 0.1 ? 1 + Math.floor(rand() * 3) : 0, not_this: 0, last: null };
  if (i === 3) {
    fm.tags_owner = ["avoid"];
    fm.tags = ["avoid", ...tags].slice(0, 7);
    fm.note = "Saturated purple gradient: loud, the thing to avoid.";
    fm.title = "Anchor Home iPhone";
  }
  made.push({ uid, themeIdx, tags });
  writeFileSync(join(paths.library, "frames", `${id}.md`), serializeFrame(fm, `# ${fm.title}\n`));
  if (haveThumb) {
    mkdirSync(join(paths.library, "assets", id), { recursive: true });
    copyFileFast(thumbSrc, join(paths.library, "assets", id, "thumb.jpg"));
  }
}

mkdirSync(join(paths.library, "strips"), { recursive: true });
GROUPS.forEach((g, order) => {
  const fm: FM = { lightwell: 1, slug: g.slug, title: g.title, pinned: true, order, by: "owner", fixer: g.fixer, created_at: isoLocal(new Date(base)) };
  writeFileSync(join(paths.library, "strips", `${g.slug}.md`), stringifyDoc(fm, `${g.title}: references for the demo library.\n`, STRIP_KEY_ORDER));
});

const db = openDb(paths);
try {
  const sync = syncCache(db, paths, { touch: true });
  writeIndex(db, paths);
  writeLibraryPatch(db, paths);
  writeStripPatches(db, paths);
  console.log(JSON.stringify({ frames: sync.total, invalid: sync.invalid.length, groups: GROUPS.map((g) => g.slug), library: paths.library }));
  if (sync.invalid.length) process.exitCode = 1;
} finally {
  db.close();
}
