import { ApiError, del, get, patch, post, qs } from "../api.js";
import { backControl } from "../components/back.js";
import { noteEditor } from "../components/note.js";
import { hexRow } from "../components/palette.js";
import { tagsBlock } from "../components/tags.js";
import { announce, clear, copyText, h, icon, say } from "../dom.js";
import { frameName, isFresh, letGoLine, shortDate, showPath, sourceHost, tidyWords } from "../fmt.js";
import { aspectOf, setAspect } from "../aspect.js";
import { applyAnswer, frames, remember } from "../store.js";

let stripCache = { at: 0, items: [] };
export async function strips() {
  if (Date.now() - stripCache.at < 4000) return stripCache.items;
  const r = await get("/api/strips");
  stripCache = { at: Date.now(), items: r.items };
  return r.items;
}
export const dropStripCache = () => {
  stripCache = { at: 0, items: [] };
};

const STUCK_MS = 24 * 3_600_000;

const reduced = () => document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;

function backLabel(from) {
  if (/^#\/deep/.test(from)) return "back to deep";
  if (/^#\/sheets/.test(from)) return "back to sheets";
  if (/^#\/group/.test(from)) return "back to the group";
  if (/^#\/sweep/.test(from)) return "back to the sweep";
  return "back to the table";
}

function mediaFor(f) {
  const fig = h("figure", { class: "loupe-media" });
  const alt = [f.title, f.mood?.length ? f.mood.join(", ") : "", f.summary ?? ""].filter(Boolean).join(". ");
  const fresh = isFresh(f);
  if (f.type === "text" || f.type === "prompt") {
    const text = f.sections?.text || f.sections?.page || f.title;
    fig.append(h("div", { class: "loupe-text title" }, text));
    return fig;
  }
  if ((f.type === "voice" || f.type === "audio") && f.urls?.original) {
    fig.append(h("audio", { class: "loupe-audio", controls: true, src: f.urls.original, "aria-label": f.title }));
    if (f.sections?.transcript) fig.append(h("p", { class: "loupe-transcript note" }, f.sections.transcript));
    return fig;
  }
  // Most captures are screen recordings and short clips; loop them silently like a GIF instead of showing one still frame.
  // Reduced motion keeps the static thumb below, same as every other view.
  if (f.type === "video" && f.state !== "latent" && f.urls?.original && !reduced()) {
    const video = h("video", {
      class: "loupe-video",
      src: f.urls.original,
      poster: f.urls.thumb ?? undefined,
      autoplay: true,
      loop: true,
      muted: true,
      playsinline: true,
      preload: "auto",
      draggable: "false",
      "aria-label": alt,
    });
    video.muted = true;
    // WCAG 2.2.2: an auto-looping clip needs a way to pause it.
    const toggle = h("button", { type: "button", class: "quiet loupe-video-toggle", "aria-label": "Pause", "aria-pressed": "false" }, icon("pause"));
    toggle.addEventListener("click", () => {
      if (video.paused) video.play();
      else video.pause();
    });
    video.addEventListener("play", () => {
      toggle.setAttribute("aria-label", "Pause");
      toggle.setAttribute("aria-pressed", "false");
      clear(toggle);
      toggle.append(icon("pause"));
    });
    video.addEventListener("pause", () => {
      toggle.setAttribute("aria-label", "Play");
      toggle.setAttribute("aria-pressed", "true");
      clear(toggle);
      toggle.append(icon("play"));
    });
    const box = h("div", { class: `loupe-print${f.state === "failed" ? " is-failed" : ""}`, dataset: { state: f.state }, style: { "--ar": aspectOf(f) } }, video, toggle);
    fig.append(box);
    return fig;
  }
  const src = f.urls?.thumb ?? (f.type === "image" || f.type === "screenshot" ? f.urls?.original : null);
  if (!src || f.state === "latent") {
    fig.append(
      h("div", { class: "loupe-matte", role: "img", "aria-label": frameName(f), style: { "--ar": aspectOf(f) } }, fresh ? null : h("span", { class: "dom" }, sourceHost(f))),
    );
    return fig;
  }
  const img = h("img", { class: "loupe-img", alt, src, draggable: "false" });
  const box = h("div", { class: `loupe-print${f.state === "developing" ? " is-developing" : ""}${f.state === "failed" ? " is-failed" : ""}`, dataset: { state: f.state }, style: { "--ar": aspectOf(f) } }, img);
  img.addEventListener("load", () => {
    if (img.naturalWidth && setAspect(f.uid, img.naturalWidth / img.naturalHeight)) box.style.setProperty("--ar", aspectOf(f));
  });
  fig.append(box);
  const big = f.urls?.original;
  if (big && big !== src && (f.type === "image" || f.type === "screenshot")) {
    const pre = new Image();
    pre.onload = () => {
      img.src = big;
    };
    pre.src = big;
  }
  return fig;
}

function flip(layer, originRect) {
  if (!originRect || reduced()) return;
  const target = layer.querySelector(".loupe-print, .loupe-matte");
  if (!target || !target.animate) return;
  const to = target.getBoundingClientRect();
  if (!to.width || !originRect.width) return;
  const dx = originRect.left - to.left;
  const dy = originRect.top - to.top;
  const sx = originRect.width / to.width;
  const sy = originRect.height / to.height;
  target.animate(
    [{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: "0 0", transform: "none" }],
    { duration: 280, easing: "cubic-bezier(0.2, 0.6, 0.2, 1)" },
  );
}

function kv(label, ...content) {
  return [h("dt", {}, label), h("dd", {}, content)];
}

function groupsBlock(f, all, rerender) {
  const mine = new Map(all.map((s) => [s.slug, s]));
  const wrap = h("div", { class: "groups-block", dataset: { groups: "" } });
  const list = h("ul", { class: "group-list", role: "list" });
  for (const slug of f.strips ?? []) {
    const s = mine.get(slug);
    list.append(
      h("li", { dataset: { group: slug } }, [
        h("a", { href: `#/group/${encodeURIComponent(slug)}`, class: "group-name" }, s?.title ?? slug),
        s?.fixer ? h("span", { class: "why" }, `why here: ${s.fixer}`) : null,
        h("button", { type: "button", class: "link", "aria-label": `take this out of ${s?.title ?? slug}`, onclick: async () => {
          try {
            const next = await patch(`/api/clips/${encodeURIComponent(f.uid)}`, { strips_remove: [slug] });
            applyAnswer(f, next);
            remember(f);
            dropStripCache();
            rerender();
          } catch (e) {
            say(e.message, { assertive: true });
          }
        } }, "not in this group"),
      ]),
    );
  }
  if (!(f.strips ?? []).length) list.append(h("li", { class: "meta" }, "not in a group yet"));
  const input = h("input", { type: "text", class: "group-input", placeholder: "add to a group", "aria-label": "Add to a group", list: "group-options", autocomplete: "off", spellcheck: "false", maxlength: "80" });
  const options = h("datalist", { id: "group-options" }, all.filter((s) => !(f.strips ?? []).includes(s.slug)).map((s) => h("option", { value: s.title })));
  input.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    const known = all.find((s) => s.title.toLowerCase() === name.toLowerCase() || s.slug === name);
    try {
      const next = await patch(`/api/clips/${encodeURIComponent(f.uid)}`, { strips_add: [known ? known.slug : name] });
      applyAnswer(f, next);
      remember(f);
      dropStripCache();
      announce(`Added to ${known?.title ?? name}.`);
      rerender();
    } catch (err) {
      say(err.message, { assertive: true });
    }
  });
  wrap.append(list, h("div", { class: "group-add" }, input, options));
  return wrap;
}

async function handedOut(f, holder) {
  try {
    const r = await get(`/api/sheets${qs({ limit: 100 })}`);
    const mine = r.items.filter((s) => (s.frames ?? []).includes(f.uid));
    if (!mine.length) return;
    const lines = [];
    for (const s of mine.slice(0, 4)) {
      let verdict = null;
      try {
        const detail = await get(`/api/sheets/${encodeURIComponent(s.id)}`);
        verdict = detail.frames.find((x) => x.uid === f.uid)?.verdict ?? null;
      } catch {
        verdict = null;
      }
      const when = shortDate(s.created_at);
      lines.push(
        h("li", {}, [
          h("a", { href: `#/sheets/${encodeURIComponent(s.id)}` }, [s.harness.replace(/-/g, " "), " · ", when, s.task_head ? ` · “${s.task_head}”` : ""]),
          verdict ? h("span", { class: "meta" }, ` · ${verdict === "used" ? "used" : "not this"}`) : null,
        ]),
      );
    }
    holder.append(h("dt", {}, "handed out"), h("dd", {}, h("ul", { class: "handed", role: "list" }, lines)));
  } catch {
    /* sheets are optional here */
  }
}

// A tidy line of what OCR read; the whole text is one click away.
function wordsBlock(raw) {
  const { short, full, more } = tidyWords(raw);
  if (!short) return null;
  const text = h("span", { class: "words" }, short);
  if (!more) return text;
  const wrap = h("span", { class: "words-wrap" }, [text, " "]);
  const toggle = h("button", { type: "button", class: "link", dataset: { act: "words-more" }, "aria-expanded": "false", onclick: () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "less" : "all of it";
    text.textContent = open ? full : short;
    text.classList.toggle("is-full", open);
  } }, "all of it");
  wrap.append(toggle);
  return wrap;
}

function fullMediaBlock(f) {
  const wrap = h("span", { class: "fullmedia" });
  const eligible = f.source?.url && f.assets?.full_media !== true && ["page", "video", "screenshot", "image"].includes(f.type);
  if (f.assets?.full_media === true) {
    wrap.append("full media kept");
    return wrap;
  }
  wrap.append("link and thumbnail kept");
  if (!eligible) return wrap;
  const ask = h("button", { type: "button", class: "link", dataset: { act: "full-media" }, onclick: () => {
    wrap.after(confirm);
    confirm.hidden = false;
    ask.setAttribute("aria-expanded", "true");
    confirm.querySelector("button")?.focus();
  }, "aria-expanded": "false" }, "get full media");
  const confirm = h("div", { class: "confirm", role: "group", "aria-label": "Get full media", hidden: true, dataset: { confirm: "full-media" } }, [
    h("p", {}, "For my own reference only. The source's terms still apply."),
    h("p", { class: "confirm-actions" }, [
      h("button", { type: "button", class: "link", dataset: { act: "confirm-full-media" }, onclick: async () => {
        try {
          await post(`/api/clips/${encodeURIComponent(f.uid)}/full-media`, { confirm: true });
          confirm.hidden = true;
          say("Fetching it. It will be here when it is in.");
        } catch (e) {
          confirm.hidden = true;
          say(e instanceof ApiError && e.status === 501 ? "This build cannot fetch full media yet." : e.message, { assertive: true });
        }
        ask.setAttribute("aria-expanded", "false");
        ask.focus();
      } }, "get it"),
      h("button", { type: "button", class: "link", onclick: () => {
        confirm.hidden = true;
        ask.setAttribute("aria-expanded", "false");
        ask.focus();
      } }, "not now"),
    ]),
  ]);
  wrap.append(" · ", ask);
  return wrap;
}

// Everything operational, behind one closed disclosure. The choice to open it holds while stepping through frames.
let aboutOpen = false;
function aboutBlock(f) {
  const facts = h("dl", { class: "facts" });
  const said = wordsBlock(f.sections?.text_seen);
  if (said) facts.append(...kv("words in it", said));
  if (f.source?.context) facts.append(...kv("context", f.source.context));
  if (f.for) facts.append(...kv("kept for", f.for));
  facts.append(
    ...kv("source", f.source?.url ? [h("a", { href: f.source.url, target: "_blank", rel: "noopener noreferrer", class: "src-link" }, sourceHost(f) || f.source.url), " · ", fullMediaBlock(f)] : "file kept"),
    ...kv("file", h("span", { class: "path", dataset: { path: "" } }, showPath(f.path)), " ", h("button", { type: "button", class: "link", dataset: { act: "copy-path" }, onclick: () => copyText(f.path).then(() => say("Copied.", { ms: 1400 })) }, "copy path")),
    ...kv("processing", cloudLine(f)),
    ...kv("cloud model", f.cloud === "off" || !f.cloud ? "off" : f.cloud, " ", h("span", { class: "meta" }, "(not in this version)")),
  );
  const box = h("details", { class: "about", dataset: { about: "" }, open: aboutOpen || null }, [h("summary", {}, [icon("next", "ic-s"), "about this frame"]), facts]);
  box.addEventListener("toggle", () => {
    aboutOpen = box.open;
  });
  handedOut(f, facts);
  return box;
}

function cloudLine(f) {
  const map = { off: "processed on this Mac", on: "processed on this Mac", sent: "sent out for processing", returned: "processed on this Mac" };
  return h("span", { class: "chemistry", dataset: { cloudMark: "" } }, [icon("local", "ic-s"), map[f.cloud ?? "off"] ?? map.off]);
}

export async function renderLoupe(layer, uid, ctx) {
  let f;
  try {
    f = await get(`/api/clips/${encodeURIComponent(uid)}`);
  } catch (e) {
    clear(layer);
    layer.append(
      h("div", { class: "view loupe", dataset: { view: "loupe" } }, [
        h("h1", { class: "vh", tabindex: "-1" }, "Loupe"),
        h("div", { class: "loupe-bar" }, backControl(backLabel(ctx.from ?? "#/table"), ctx.close)),
        h("p", { class: "note" }, e.status === 404 ? "This frame is not in the library." : e.message),
      ]),
    );
    return;
  }
  remember(f);
  frames.set(f.uid, { ...frames.get(f.uid), ...f });
  patch(`/api/clips/${encodeURIComponent(f.uid)}`, { opened: true }).catch(() => {});

  const all = await strips().catch(() => []);
  const from = ctx.from ?? "#/table";
  const rowName = ctx.rowKey === "fresh" ? "fresh" : all.find((s) => s.slug === ctx.rowKey)?.title ?? (ctx.rowKey === "lead" ? null : ctx.rowKey ? "this row" : null);
  const i = ctx.row.indexOf(f.uid);
  const bar = h("div", { class: "loupe-bar" }, [
    backControl(backLabel(from), ctx.close),
    ctx.row.length > 1 && rowName
      ? h("div", { class: "loupe-step", role: "group", "aria-label": `Frames in ${rowName}` }, [
          h("button", { type: "button", class: "quiet", "aria-label": `Previous in ${rowName}`, disabled: i <= 0, onclick: () => ctx.step(-1), dataset: { step: "prev" } }, icon("back")),
          h("span", { class: "meta" }, rowName),
          h("button", { type: "button", class: "quiet", "aria-label": `Next in ${rowName}`, disabled: i < 0 || i >= ctx.row.length - 1, onclick: () => ctx.step(1), dataset: { step: "next" } }, icon("next")),
        ])
      : h("span"),
    h("span", { class: "meta loupe-kept" }, `kept ${shortDate(f.captured_at)}`),
  ]);

  const side = h("div", { class: "loupe-side" });
  const paint = () => {
    clear(side);
    side.append(noteEditor(f));
    if (f.state === "failed") side.append(h("p", { class: "meta fail-line" }, "I couldn't read this one. It is kept. taste doctor says why."));
    else if (isFresh(f)) {
      const stuck = Date.now() - Date.parse(f.captured_at) > STUCK_MS;
      side.append(h("p", { class: "meta developing-line" }, stuck ? ["still developing on this Mac. If it never does: ", h("code", {}, "taste reindex --enrich-missing")] : "still developing on this Mac"));
    }
    const hexes = hexRow(f);
    const mood = f.mood?.length ? h("p", { class: "label mood" }, f.mood.join(" · ")) : null;
    if (hexes || mood) side.append(h("div", { class: "loupe-look" }, hexes, mood));
    side.append(h("div", { class: "loupe-sort" }, groupsBlock(f, all, paint), tagsBlock(f, { onChange: (n) => Object.assign(f, n) })));
    side.append(
      aboutBlock(f),
      h("div", { class: "loupe-foot" }, h("button", { type: "button", class: "quiet let-go", dataset: { act: "let-go" }, onclick: () => letGo(f.uid, { after: ctx.close }) }, "let go")),
    );
  };
  paint();

  // A playing <video> can keep decoding after its node is gone until the DOM element is garbage collected; stop it now,
  // which matters when the owner steps through several video frames in a row (ctx.step).
  for (const v of layer.querySelectorAll("video")) {
    v.pause();
    v.removeAttribute("src");
    v.load();
  }
  clear(layer);
  const root = h("div", { class: "view loupe", dataset: { view: "loupe" } }, [h("h1", { class: "vh", tabindex: "-1" }, f.title), bar, h("div", { class: "loupe-grid" }, [mediaFor(f), side])]);
  layer.append(root);
  layer.scrollTop = 0;
  const first = !layer.dataset.shown;
  layer.dataset.shown = "1";
  if (first) flip(layer, ctx.originRect);
  announce(`${f.title}, ${f.type}`);
}

export async function letGo(uid, { after } = {}) {
  let f = frames.get(uid);
  if (!f?.path) f = await get(`/api/clips/${encodeURIComponent(uid)}`).catch(() => f);
  try {
    await del(`/api/clips/${encodeURIComponent(uid)}`);
  } catch (e) {
    say(e.message, { assertive: true });
    return;
  }
  const tiles = [...document.querySelectorAll(`button.frame[data-frame="${CSS.escape(uid)}"]`)].map((b) => b.closest("li")).filter(Boolean);
  tiles.forEach((li) => (li.hidden = true));
  after?.();
  say(letGoLine(f ?? {}), {
    action: "undo",
    ms: 10_000,
    onaction: async () => {
      try {
        await post(`/api/clips/${encodeURIComponent(uid)}/restore`);
        tiles.forEach((li) => (li.hidden = false));
        announce("Back where it was.");
      } catch (e) {
        say(e.message, { assertive: true });
      }
    },
  });
}
