// Fills the sandbox library at $TASTE_HOME for the M8 before and after pictures.
//   bun scripts/m8/library.ts <art folder>
// Pictures: the drawn art (art.html), one voice note, one text.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseFrameText, serializeFrame } from "../../src/core/frame.ts";
import { stringifyDoc } from "../../src/core/frontmatter.ts";
import { isoLocal } from "../../src/core/ids.ts";
import { ingest } from "../../src/core/ingest.ts";
import { ensureLibrary, listFrameFiles } from "../../src/core/library.ts";
import { resolvePaths } from "../../src/core/paths.ts";
import { STRIP_KEY_ORDER, type FM } from "../../src/core/schema.ts";

const ROOT = resolve(import.meta.dir, "..", "..");
const art = resolve(process.argv[2]!);
const paths = resolvePaths();
ensureLibrary(paths);
const DAY = 86_400_000;
const cli = (...a: string[]) => {
  const r = spawnSync("bun", [join(ROOT, "src", "cli", "main.ts"), ...a], { cwd: ROOT, encoding: "utf8", env: { ...process.env, TASTE_NET: "deny" } });
  if (r.status !== 0) console.error(a.join(" "), r.status, r.stderr);
  return r.stdout;
};

interface Item { file?: string; title: string; days: number; tags?: string[]; groups?: string[]; note?: string; context?: string; mood?: string[]; url?: string; text?: string; for?: string; app?: string; thumb?: string }
const A = (f: string) => join(art, f);
const ITEMS: Item[] = [
  { file: A("sun-crossing.mp4"), title: "Sun crossing", days: 0.2, tags: ["motion", "polygon", "gradient", "landscape"], groups: ["dusk-and-grain"], mood: ["dusk", "warm"], url: "https://www.behance.net/gallery/sun-crossing" },
  { file: A("swiss-circle.png"), title: "Half light, winter programme", days: 0.5, tags: ["poster", "swiss", "bold grotesque", "print"], groups: ["type-that-carries"], mood: ["vivid", "warm"], note: "One circle and two words. Nothing else needed.", url: "https://www.are.na/block/half-light" },
  { file: A("breathing-type.mp4"), title: "Breathing type", days: 0.9, tags: ["motion", "kinetic type", "bold grotesque"], groups: ["type-that-carries"], mood: ["clean", "warm"], url: "https://vimeo.com/breathing-type" },
  { file: A("ceramic.png"), title: "Two vessels", days: 1.4, tags: ["photo", "ceramic", "still life"], mood: ["soft", "muted"], url: "https://www.pinterest.com/pin/two-vessels" },
  { file: A("phones/5.jpg"), title: "Checkout, citrus", days: 2.1, tags: ["mobile", "card", "bold grotesque"], groups: ["quiet-screens"], mood: ["muted", "warm"] },
  { file: A("ridgelines.mp4"), title: "Ridgelines", days: 2.6, tags: ["motion", "generative", "line art"], mood: ["night", "clean"], url: "https://www.are.na/block/ridgelines" },
  { file: A("grid-index.png"), title: "Atelier Nord", days: 3.2, tags: ["website", "grid", "portfolio"], groups: ["quiet-screens"], mood: ["clean", "muted"], url: "https://ateliernord.example/work" },
  { file: A("serif-page.png"), title: "The house that kept its lamps on", days: 3.9, tags: ["editorial", "serif", "book"], groups: ["type-that-carries"], mood: ["clean", "soft"], for: "beat tape" },
  { file: A("card-swipe.mp4"), title: "Card swipe", days: 4.4, tags: ["motion", "mobile", "card"], groups: ["quiet-screens"], mood: ["clean", "warm"], url: "https://dribbble.com/shots/card-swipe" },
  { file: A("moss.png"), title: "Moss study", days: 5.1, tags: ["texture", "nature"], mood: ["muted", "cool"] },
  { file: A("ember-ridge.png"), title: "Ember ridge", days: 41, tags: ["game", "polygon", "gradient", "landscape"], groups: ["dusk-and-grain"], mood: ["grainy", "warm"], note: "Grain, dusk light, soft polygon shapes, warm gradient.", context: "saved from the evening walk", for: "beat tape" },
  { file: A("dusk-hills.png"), title: "Dusk hills", days: 22, tags: ["illustration", "polygon", "gradient"], groups: ["dusk-and-grain"], mood: ["dusk", "warm"], note: "That dusk light, keep for the game menu.", url: "https://www.behance.net/gallery/dusk-hills" },
  { file: A("polygon-dunes.png"), title: "Polygon dunes", days: 26, tags: ["illustration", "polygon", "poster"], groups: ["dusk-and-grain"], mood: ["warm", "grainy"] },
  { file: A("arches.png"), title: "Arches", days: 31, tags: ["illustration", "geometric", "print"], groups: ["dusk-and-grain"], mood: ["warm", "soft"] },
  { file: A("weather.png"), title: "Clear until ten", days: 33, tags: ["mobile", "gradient", "light type"], groups: ["dusk-and-grain", "quiet-screens"], mood: ["warm", "soft"] },
  { file: A("night-valley.png"), title: "Night valley", days: 35, tags: ["illustration", "polygon", "landscape"], groups: ["dusk-and-grain"], mood: ["night", "cool"] },
  { file: A("player.png"), title: "Low Tide player", days: 38, tags: ["mobile", "player", "card"], groups: ["dusk-and-grain"], mood: ["dusk", "warm"], for: "beat tape" },
  { file: A("stripes.png"), title: "Serape stripes", days: 44, tags: ["texture", "pattern"], groups: ["dusk-and-grain"], mood: ["warm", "muted"] },
  { file: A("type-slow.png"), title: "Slow, in two weights", days: 24, tags: ["poster", "high contrast serif", "print"], groups: ["type-that-carries"], mood: ["clean", "warm"], note: "Letters cropped until they turn into shapes." },
  { file: A("wordmark-oda.png"), title: "oda", days: 28, tags: ["wordmark", "geometric sans", "brand"], groups: ["type-that-carries"], mood: ["vivid", "warm"] },
  { file: A("jazz.png"), title: "Blue hour sessions", days: 30, tags: ["album cover", "geometric sans", "rhythm"], groups: ["type-that-carries"], mood: ["warm", "muted"] },
  { file: A("ticket.png"), title: "Lisboa to Porto", days: 36, tags: ["ticket", "geometric sans", "print"], groups: ["type-that-carries"], mood: ["warm", "muted"] },
  { file: A("wine-label.png"), title: "Rosal label", days: 47, tags: ["packaging", "didone", "label"], groups: ["type-that-carries"], mood: ["soft", "muted"] },
  { file: A("phones/2.jpg"), title: "Saved places", days: 19, tags: ["mobile", "wordmark", "bold grotesque"], groups: ["quiet-screens", "type-that-carries"], mood: ["clean", "bright"], note: "Quiet white ground, imagery doing the talking." },
  { file: A("phones/20.jpg"), title: "Balance, rose", days: 27, tags: ["mobile", "editorial", "photo"], groups: ["quiet-screens"], mood: ["soft", "muted"] },
  { file: A("phones/12.jpg"), title: "Good morning, embers", days: 29, tags: ["mobile", "photo", "aerial"], groups: ["quiet-screens"], mood: ["dusk", "warm"] },
  { file: A("phones/3.jpg"), title: "Discover, night", days: 34, tags: ["mobile", "photo", "aerial"], groups: ["quiet-screens"], mood: ["night", "cool"] },
  { file: A("field-notes.png"), title: "Fieldnotes", days: 39, tags: ["website", "hero", "product photo"], groups: ["quiet-screens"], mood: ["clean", "cool"] },
  { file: A("bank-cards.png"), title: "Fern cards", days: 43, tags: ["brand", "card", "mockup"], groups: ["quiet-screens"], mood: ["clean", "muted"] },
  { file: A("phones/10.jpg"), title: "Reading list, lilac", days: 51, tags: ["mobile", "illustration"], mood: ["bright", "soft"] },
  { file: A("phones/9.jpg"), title: "Trips", days: 55, tags: ["mobile", "collage", "serif"], mood: ["bright", "cool"] },
  { file: A("phones/11.jpg"), title: "Inbox", days: 58, tags: ["mobile", "chat", "pattern"], mood: ["cool", "soft"] },
  { file: A("phones/4.jpg"), title: "Now playing, bars", days: 61, tags: ["mobile", "food", "mockup"], mood: ["bright", "clean"] },
  { file: A("phones/18.jpg"), title: "Welcome back, violet", days: 63, tags: ["avoid", "mobile", "gradient"], mood: ["cool", "vivid"], note: "Saturated purple gradient: loud, the thing to avoid." },
  { file: A("phones/19.jpg"), title: "Sleep", days: 66, tags: ["mobile", "illustration"], mood: ["muted", "cool"] },
  { file: A("rings.mp4"), title: "Rings", days: 14, tags: ["motion", "geometric", "optical"], mood: ["vivid", "cool"], url: "https://vimeo.com/rings" },
  { file: A("slow-water.mp4"), title: "Slow water", days: 16, tags: ["motion", "generative", "landscape"], mood: ["cool", "soft"], url: "https://vimeo.com/slow-water" },
  { file: A("old-camera.avi"), title: "Old camera tape", days: 17, tags: ["motion", "optical"], mood: ["vivid", "cool"] },
  { url: "https://www.youtube.com/watch?v=lampmaker", title: "How a paper lamp is made", days: 18, tags: ["motion", "craft", "paper"], mood: ["warm", "soft"], thumb: A("morning-ridge.png") },
  { file: A("blue-forms.png"), title: "Forms in blue", days: 21, tags: ["illustration", "geometric", "print"], mood: ["vivid", "warm"] },
  { file: A("morning-ridge.png"), title: "Morning ridge", days: 49, tags: ["illustration", "polygon", "landscape"], mood: ["cool", "soft"] },
  { file: A("chair.png"), title: "Orange chair", days: 53, tags: ["furniture", "illustration"], mood: ["muted", "warm"] },
  { file: A("fruit.png"), title: "Two fruits", days: 57, tags: ["illustration", "geometric", "print"], mood: ["bright", "warm"] },
  { file: join(ROOT, "tests", "fixtures", "audio", "voice.m4a"), title: "Voice note, menu light", days: 9, tags: ["voice"] },
  { text: "Type should feel like someone took their time.", title: "Type should feel like someone took their time.", days: 10, tags: ["writing"] },
];

const byUid = new Map<string, Item>();
for (const it of ITEMS) {
  if (it.file && !existsSync(it.file)) continue;
  const at = new Date(Date.now() - it.days * DAY);
  const note = it.note;
  const r = ingest(paths, { kind: it.file ? "file" : it.text ? "text" : "url", path: it.file, url: it.file ? undefined : it.url, text: it.text, title: it.title, note, for: it.for, via: "import", capturedAt: at }, { now: at, dedupe: false });
  byUid.set(r.uid, it);
}
cli("enrich", "--drain");

for (const id of listFrameFiles(paths)) {
  const file = id.startsWith("/") ? id : join(paths.library, "frames", id.endsWith(".md") ? id : `${id}.md`);
  const doc = parseFrameText(readFileSync(file, "utf8"));
  const fm = doc.fm as FM & Record<string, any>;
  const it = byUid.get(String(fm.uid));
  if (!it) continue;
  if (it.tags) {
    fm.tags = it.tags;
    fm.tags_why = Object.fromEntries(it.tags.map((t) => [t, `Claude saw ${t} in this one`]));
    if (it.tags[0] === "avoid") fm.tags_owner = ["avoid"];
  }
  if (it.mood) fm.mood = it.mood;
  if (it.groups) fm.strips = it.groups;
  if (it.url || it.context) fm.source = { ...(fm.source ?? {}), url: it.url ?? null, context: it.context ?? null };
  if (it.thumb) {
    const name = file.split("/").pop()!.replace(/\.md$/, "");
    spawnSync("mkdir", ["-p", join(paths.library, "assets", name)]);
    spawnSync("magick", [it.thumb, "-resize", "640x", "-gravity", "center", "-crop", "640x360+0+0", "+repage", join(paths.library, "assets", name, "thumb.jpg")]);
    fm.assets = { original: null, thumb: `assets/${name}/thumb.jpg`, extra: [], full_media: false };
    fm.type = "video";
  }
  fm.state = "fixed";
  fm.enrich = { ...(fm.enrich ?? {}), done: true };
  if (it.title === "Old camera tape") fm.state = "fixed";
  writeFileSync(file, serializeFrame(fm, doc.body));
}

const GROUPS = [
  ["dusk-and-grain", "dusk and grain", "soft light, polygon shapes, warm gradient", true],
  ["type-that-carries", "type that carries a page", "letters large enough to be the picture", true],
  ["quiet-screens", "quiet screens", "one thing at a time on a plain ground", false],
] as const;
GROUPS.forEach(([slug, title, fixer, pinned], order) => {
  const fm: FM = { lightwell: 1, slug, title, pinned, order, by: "owner", fixer, created_at: isoLocal(new Date(Date.now() - 40 * DAY)) };
  writeFileSync(join(paths.library, "strips", `${slug}.md`), stringifyDoc(fm, "", STRIP_KEY_ORDER));
});
writeFileSync(join(paths.state, "config.json"), `${JSON.stringify({ sweep_weekday: new Date().getDay() })}\n`);
cli("reindex");
console.log(JSON.stringify({ frames: byUid.size, library: paths.library }));
