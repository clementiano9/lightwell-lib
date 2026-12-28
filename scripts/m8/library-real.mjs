// The other demo library: like a real one. 525 frames, mostly tall phone screenshots, three notes in all, no pinned group, eight automatic groups.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "../../tests/ui/_harness.mjs";

const HUES = [[24, "#c8643c"], [210, "#3f72c4"], [262, "#6b4bc9"], [150, "#2f8f68"], [345, "#c94a6a"], [44, "#d79a2b"], [190, "#2b8d9a"], [0, "#33302e"]];
const SCREENS = 64;
const WORDS = ["Good morning", "Your week", "Saved places", "Discover", "Now playing", "Checkout", "Welcome back", "Sleep", "Balance", "Trips", "Reading list", "Inbox"];

// Drawn phone screens, seeded, so nothing here is anyone's work.
function screen(i) {
  let n = i * 7919 + 13;
  const r = () => ((n = (Math.imul(n, 1103515245) + 12345) >>> 0) / 2 ** 32);
  const [hue, accent] = HUES[i % HUES.length];
  const dark = i % 3 === 0;
  const bg = dark ? `hsl(${hue} 18% 10%)` : i % 5 === 0 ? `linear-gradient(hsl(${hue} 60% 78%),hsl(${(hue + 40) % 360} 55% 90%))` : `hsl(${hue} 22% 96%)`;
  const ink = dark ? "#f3efe9" : "#1d1a18";
  const card = dark ? `hsl(${hue} 16% 18%)` : "#fff";
  const pic = () => `linear-gradient(${Math.round(r() * 360)}deg,hsl(${(hue + r() * 60) % 360} 55% ${35 + r() * 30}%),hsl(${(hue + 120 * r()) % 360} 45% 70%))`;
  const rows = [
    () => `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">${Array.from({ length: 6 }, () => `<div style="height:150px;border-radius:18px;background:${pic()}"></div>`).join("")}</div>`,
    () => Array.from({ length: 6 }, () => `<div style="display:flex;gap:14px;align-items:center;margin-bottom:14px;padding:12px;border-radius:18px;background:${card}"><div style="width:56px;height:56px;border-radius:14px;background:${pic()}"></div><div style="flex:1"><div style="height:11px;width:${40 + r() * 45}%;background:${ink};opacity:.75;border-radius:6px"></div><div style="height:8px;width:${30 + r() * 40}%;margin-top:9px;background:${ink};opacity:.25;border-radius:6px"></div></div></div>`).join(""),
    () => `<div style="height:300px;border-radius:26px;background:${pic()}"></div><div style="height:12px;width:70%;margin:26px 0 12px;background:${ink};opacity:.7;border-radius:6px"></div>${Array.from({ length: 4 }, () => `<div style="height:8px;width:${70 + r() * 30}%;margin-top:10px;background:${ink};opacity:.22;border-radius:6px"></div>`).join("")}<div style="margin-top:34px;height:56px;border-radius:28px;background:${accent}"></div>`,
    () => `<div style="display:flex;align-items:end;gap:10px;height:240px;padding:20px;border-radius:22px;background:${card}">${Array.from({ length: 7 }, () => `<div style="flex:1;height:${20 + r() * 80}%;border-radius:8px;background:${accent};opacity:${0.4 + r() * 0.6}"></div>`).join("")}</div><div style="margin-top:22px;font-size:72px;font-weight:600">${Math.round(r() * 90 + 10)}</div>`,
  ];
  return `<div style="box-sizing:border-box;width:390px;height:844px;padding:22px;background:${bg};color:${ink};font-family:Avenir Next,sans-serif;overflow:hidden"><div style="display:flex;justify-content:space-between;font-size:14px;font-weight:600"><span>9:41</span><span style="opacity:.5">●●●</span></div><h1 style="font-size:34px;margin:34px 0 22px">${WORDS[i % WORDS.length]}</h1>${rows[Math.floor(r() * rows.length)]()}</div>`;
}

export async function drawPhones(dir) {
  if (existsSync(join(dir, ".done"))) return;
  mkdirSync(dir, { recursive: true });
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (let i = 0; i < SCREENS; i++) {
    await page.setContent(`<body style="margin:0">${screen(i)}</body>`);
    await page.screenshot({ path: join(dir, `${i}.jpg`), type: "jpeg", quality: 78 });
  }
  await browser.close();
  // A few pages and photos among them, as there are in a real one.
  for (let i = 0; i < 8; i++) spawnSync("magick", ["-size", "640x400", `gradient:hsl(${HUES[i][0]},45%,40%)-hsl(${(HUES[i][0] + 50) % 360},50%,78%)`, "-quality", "80", join(dir, `w${i}.jpg`)]);
  writeFileSync(join(dir, ".done"), "");
}

export const GROUPS = [["mobile-list", "mobile list"], ["dark-screens", "dark screens"], ["blue-and-cool", "blue and cool"], ["charts", "charts"], ["soft-gradient", "soft gradient"], ["card-grid", "card grid"], ["warm-onboarding", "warm onboarding"], ["reading", "reading"]];
const TAGS = ["mobile", "list", "card", "chart", "gradient", "onboarding", "editorial", "dark"];

// fresh: how many arrived in the last day. note: whether the lead has one. wideLead: a page leads instead of a phone screen.
export async function fillReal({ home, state, cli }, { count = 525, fresh = 2, note = false, wideLead = false, art = join(tmpdir(), "lw-m8-phones-v1") } = {}) {
  await drawPhones(art);
  for (const d of ["frames", "assets", "strips"]) mkdirSync(join(home, d), { recursive: true });
  const DAY = 86_400_000;
  const uidOf = (i) => `01KREAM${String(i).padStart(19, "0")}`;
  for (let i = 0; i < count; i++) {
    const wide = i === fresh ? wideLead : i % 9 === 4;
    const src = wide ? `w${i % 8}.jpg` : `${(i * 11) % SCREENS}.jpg`;
    const at = new Date(Date.now() - (i < fresh ? (i + 1) * 3_600_000 : (20 + (i / count) * 400) * DAY)).toISOString();
    const id = `${at.slice(0, 10)}-screen-${String(i).padStart(3, "0")}`;
    mkdirSync(join(home, "assets", id), { recursive: true });
    copyFileSync(join(art, src), join(home, "assets", id, "thumb.jpg"));
    const hue = HUES[((i * 11) % SCREENS) % 8];
    const g = GROUPS[i % 11]?.[0];
    const lines = ["---", "lightwell: 1", `uid: ${uidOf(i)}`, `title: "IMG_${4000 + i}"`, "title_by: auto", `type: ${wide ? "image" : "screenshot"}`, "state: fixed", `captured_at: ${at}`, "captured_via: import", "source: {url: null, app: null, context: null}", `assets: {original: null, thumb: assets/${id}/thumb.jpg, extra: [], full_media: false}`, `palette: ["${hue[1]}", "#f4f1ec", "#1d1a18"]`, "light: {temperature: 0.50, brightness: 0.60, grain: 0.00, saturation: 0.40}", `mood: [${hue[0] < 60 ? "warm" : "cool"}, clean]`, `tags: [mobile, ${TAGS[i % 8]}]`, `strips: [${g ?? ""}]`, ...(i === fresh && note || i === 90 || i === 200 ? ['note: "The way the numbers breathe."'] : []), "cloud: off", "enrich: {version: 1, done: true, stages: {}}", "---", `# IMG_${4000 + i}`, ""];
    writeFileSync(join(home, "frames", `${id}.md`), lines.join("\n"));
  }
  GROUPS.forEach(([slug, title], order) => writeFileSync(join(home, "strips", `${slug}.md`), `---\nlightwell: 1\nslug: ${slug}\ntitle: ${title}\npinned: false\norder: ${order}\nby: auto\nfixer: "${TAGS[order]}, ${title}"\n---\n`));
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  writeFileSync(join(state, "shelf.json"), JSON.stringify({ date, uid: uidOf(fresh) }));
  writeFileSync(join(state, "config.json"), "{}\n");
  const r = cli("reindex");
  if (r.status !== 0) throw new Error(r.stderr);
}
