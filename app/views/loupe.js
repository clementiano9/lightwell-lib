import { ApiError, del, get, patch, post, qs } from "../api.js";
import { aspectOf, setAspect } from "../aspect.js";
import { backControl } from "../components/back.js";
import { clipBad, clipsOn, clipSrc, clipStart, clipTime, playable, reduced } from "../components/clips.js";
import { adder, cross, focusLine, openAdd } from "../components/add.js";
import { claudeParts } from "../components/cloud.js";
import { noteEditor } from "../components/note.js";
import { frameButton } from "../components/frame.js";
import { hexRow } from "../components/palette.js";
import { tagsBlock } from "../components/tags.js";
import { announce, clear, copyText, h, icon, iconButton, say } from "../dom.js";
import { contextOf, frameName, hexOf, isFresh, letGoLine, shortDate, showPath, sourceHost, tidyWords } from "../fmt.js";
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

const placeOf = (from) => {
  const m = /^#\/(deep|sheets|group|sweep)(\?q=)?/.exec(from);
  if (!m) return ["table", "Back to the table"];
  if (m[1] === "deep") return m[2] ? ["search", "Back to the search"] : ["deep", "Back to Deep"];
  return m[1] === "sheets" ? ["sheets", "Back to Sheets"] : [m[1], `Back to the ${m[1]}`];
};
export const backTo = (from, target) => {
  const [text, name] = placeOf(from);
  return backControl(text, target, name);
};

const chip = (...kids) => h("div", { class: "print-chip" }, kids);
const word = (text, onclick, props = {}) => h("button", { type: "button", class: "chip-word", onclick, ...props }, text);
const hostLink = (f) => h("a", { class: "chip-word src-link", href: f.source.url, target: "_blank", rel: "noopener noreferrer" }, [icon("out", "ic-s"), sourceHost(f)]);

// A clip loops in silence, from the moment it had on the wall, with one control to hold it (WCAG 2.2.2).
function clipPrint(f, box) {
  const video = h("video", { class: "loupe-video", loop: true, muted: true, playsinline: true, preload: "auto", draggable: "false", "aria-label": f.title });
  video.muted = true;
  const toggle = iconButton("pause", "Pause", () => (video.paused ? video.play().catch(() => {}) : video.pause()), { class: "loupe-video-toggle", dataset: { act: "clip" } });
  const paint = () => {
    toggle.setAttribute("aria-label", video.paused ? "Play" : "Pause");
    toggle.replaceChildren(icon(video.paused ? "play" : "pause"));
  };
  const cannot = () => {
    clipBad.add(f.uid);
    video.remove();
    control.replaceChildren(h("span", { class: "chip-word chip-fail", dataset: { cannotPlay: "" } }, "can't play here"), word("copy path", () => copyText(f.path).then(() => say("Copied.", { ms: 1400 }))));
    control.classList.remove("is-icon");
  };
  const control = chip(toggle);
  control.classList.add("is-icon");
  video.addEventListener("loadedmetadata", () => {
    video.currentTime = clipTime.get(f.uid) ?? clipStart(video);
  });
  video.addEventListener("seeked", () => video.classList.add("is-ready"), { once: true });
  video.addEventListener("playing", () => video.classList.add("is-ready"), { once: true });
  video.addEventListener("timeupdate", () => video.readyState > 1 && clipTime.set(f.uid, video.currentTime));
  video.addEventListener("play", paint);
  video.addEventListener("pause", paint);
  video.addEventListener("error", () => video.getAttribute("src") && cannot());
  video.src = clipSrc(f);
  box.append(video, control);
  if (clipsOn()) video.play().catch(() => {});
  paint();
}

const RIGHTS = "For my own reference. The source's terms apply.";
let fetching = 0;
// Full media (DR-14): the link, one word to ask, the rights line on asking, then fetching, the reason it failed, or the clip itself.
function fullMedia(f, { ask, again = "try again", lead = [], onKept }) {
  const box = h("span", { class: "fullmedia", dataset: { fullMedia: "" } });
  const set = (...kids) => box.replaceChildren(...[...lead.map((x) => x()), ...kids].filter(Boolean));
  const watch = () => {
    clearTimeout(fetching);
    fetching = setTimeout(async () => {
      if (!box.isConnected) return;
      try {
        remember(applyAnswer(f, await get(`/api/clips/${encodeURIComponent(f.uid)}`)));
      } catch {
        /* asked again below */
      }
      draw();
    }, 1500);
  };
  const confirm = () => {
    set(
      h("span", { class: "chip-line", dataset: { confirm: "full-media" } }, RIGHTS),
      word("get it", async () => {
        try {
          await post(`/api/clips/${encodeURIComponent(f.uid)}/full-media`, { confirm: true });
          f.full_media = { status: "fetching" };
          draw();
          announce("Fetching.");
        } catch (e) {
          say(e instanceof ApiError && e.status === 501 ? "This build cannot fetch full media yet." : e.message, { assertive: true });
          draw();
        }
      }, { dataset: { act: "confirm-full-media" } }),
      word("not now", () => {
        draw();
        box.querySelector("[data-act=full-media]")?.focus();
      }),
    );
    box.querySelector("[data-act=confirm-full-media]").focus();
  };
  function draw() {
    const { status = "none", reason } = f.full_media ?? {};
    box.dataset.fullMedia = status;
    if (status === "kept") {
      set(h("span", { class: "chip-word" }, "kept"));
      onKept?.();
    } else if (status === "fetching") {
      set(h("span", { class: "chip-word", role: "status" }, "fetching"));
      watch();
    } else if (status === "failed") set(h("span", { class: "chip-line chip-fail", role: "status" }, `not fetched: ${reason ?? "the download did not finish"}`), word(again, confirm, { dataset: { act: "full-media" } }));
    else set(word(ask, confirm, { dataset: { act: "full-media" } }));
  }
  draw();
  return box;
}

function mediaFor(f, repaint) {
  const fig = h("figure", { class: "loupe-media" });
  const alt = [f.title, f.mood?.length ? f.mood.join(", ") : "", f.summary ?? ""].filter(Boolean).join(". ");
  if (f.type === "text" || f.type === "prompt") {
    fig.append(h("div", { class: "loupe-text title" }, f.sections?.text || f.sections?.page || f.title));
    return fig;
  }
  if ((f.type === "voice" || f.type === "audio") && !f.urls?.original) {
    fig.append(frameButton(f).querySelector(".wave"));
    return fig;
  }
  if (f.type === "voice" || f.type === "audio") {
    fig.append(frameButton(f).querySelector(".wave"), h("audio", { class: "loupe-audio", controls: true, src: f.urls.original, "aria-label": f.title }));
    if (f.sections?.transcript) fig.append(h("p", { class: "loupe-transcript note" }, f.sections.transcript));
    return fig;
  }
  const src = f.state === "latent" ? null : f.urls?.thumb ?? (f.type === "image" || f.type === "screenshot" ? f.urls?.original : null);
  const box = h("div", { class: `loupe-print${src ? "" : " loupe-matte"}`, dataset: { state: f.state }, style: { "--ar": aspectOf(f) } });
  fig.append(box);
  if (!src) {
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", frameName(f));
  } else {
    const img = h("img", { class: "loupe-img", alt, src, draggable: "false" });
    img.addEventListener("load", () => {
      if (img.naturalWidth && setAspect(f.uid, img.naturalWidth / img.naturalHeight)) box.style.setProperty("--ar", aspectOf(f));
    });
    box.append(img);
    const big = f.urls?.original;
    if (big && big !== src && (f.type === "image" || f.type === "screenshot")) {
      const pre = new Image();
      pre.onload = () => {
        img.src = big;
      };
      pre.src = big;
    }
  }
  if (playable(f)) clipPrint(f, box);
  else if (f.type === "video" && f.source?.url && f.state !== "latent") box.append(chip(fullMedia(f, { ask: "keep the video", lead: [() => hostLink(f)], onKept: () => playable(f) && repaint() })));
  return fig;
}

function flip(layer, originRect) {
  if (!originRect || reduced()) return;
  const target = layer.querySelector(".loupe-print");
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

function groupsBlock(f, all, save) {
  const by = new Map(all.map((s) => [s.slug, s]));
  const mine = f.strips ?? [];
  const list = h("ul", { class: "group-list", role: "list", "aria-label": "Groups" }, mine.map((slug, i) => {
    const s = by.get(slug);
    const title = s?.title ?? slug;
    return h("li", { dataset: { group: slug } }, [
      h("a", { href: `#/group/${encodeURIComponent(slug)}`, class: "group-name", "aria-description": s?.fixer ?? null, dataset: { tip: s?.fixer ?? null } }, title),
      cross(`Take this out of ${title}`, () => save({ strips_remove: [slug] }, { line: "group", at: i, said: `Taken out of ${title}.`, undo: { strips_add: [slug] } }), { class: "x-quiet", dataset: { act: "ungroup", tip: "Take out" } }),
    ]);
  }));
  const add = adder("group", "Add to a group", { class: "group-input", placeholder: "group", list: "group-options", submit: (name) => {
    const known = all.find((s) => s.title.toLowerCase() === name.toLowerCase() || s.slug === name);
    save({ strips_add: [known ? known.slug : name] }, { add: "group" }).then((ok) => ok && announce(`Added to ${known?.title ?? name}.`));
  } });
  return h("div", { class: "groups-block", dataset: { groups: "", line: "group" } }, [list, ...add, h("datalist", { id: "group-options" }, all.filter((s) => !mine.includes(s.slug)).map((s) => h("option", { value: s.title })))]);
}

const MOODS = 4;
// Undo gives the former list back. An automatic one is asked for again first, so that it stays automatic when the answer is the same.
const undoLook = (f, key) => {
  const was = { [key]: key === "palette" ? f.palette.map((x) => `#${hexOf(x)}`) : [...f.mood] };
  if (f[`${key}_by`] === "owner") return [was];
  const list = String(f[key]);
  return [{ [key]: null }, () => (String(f[key] ?? []) === list ? null : was)];
};
function lookBlock(f, save) {
  const mood = f.mood ?? [];
  const auto = ["palette", "mood"].filter((k) => f[`${k}_by`] === "owner");
  return h("div", { class: "loupe-look" }, [
    // Words and sound have no colours of their own, so nothing is asked for there.
    !f.palette?.length && ["text", "prompt", "voice", "audio"].includes(f.type) ? null : hexRow(f, {
      change: (palette) => save({ palette }, { add: "colour" }),
      remove: (palette, hex, at) => save({ palette }, { line: "colour", at, said: `Removed #${hex}.`, undo: undoLook(f, "palette") }),
    }),
    h("div", { class: "chip-set", dataset: { line: "mood" } }, [
      h("div", { class: "chip-set mood", role: "list", "aria-label": "Mood" }, mood.map((m, at) =>
        h("span", { class: "chip", role: "listitem", dataset: { mood: m } }, [h("span", {}, m), cross(`Remove mood ${m}`, () => save({ mood: mood.filter((x) => x !== m) }, { line: "mood", at, said: `Removed ${m}.`, undo: undoLook(f, "mood") }))]),
      )),
      ...(mood.length < MOODS ? adder("mood", "Add a mood", { class: "mood-field", placeholder: "mood", maxlength: "30", submit: (v) => save({ mood: [...mood, v.toLowerCase()] }, { add: "mood" }) }) : []),
      auto.length ? h("button", { type: "button", class: "x", dataset: { act: "automatic", tip: "Automatic again" }, "aria-label": "Set colours and mood automatically again", onclick: () => save(Object.fromEntries(auto.map((k) => [k, null])), { add: null, line: "mood", at: 0 }) }, icon("again")) : null,
    ]),
  ]);
}

// The project reads as a line and is a field when it is clicked.
function projectLine(f, save) {
  const btn = h("button", { type: "button", class: `meta loupe-for click-edit${f.for ? "" : " is-empty"}`, "aria-label": f.for ? `for ${f.for}, change the project` : "for a project", dataset: { act: "project", tip: f.for ? null : "For a project" }, onclick: () => {
    btn.hidden = true;
    input.hidden = false;
    input.focus();
    input.select();
  } }, f.for ? `for ${f.for}` : "for…");
  const close = (back) => {
    if (input.hidden) return;
    input.value = f.for ?? "";
    btn.hidden = false;
    if (back) btn.focus();
    input.hidden = true;
  };
  const done = (back) => {
    const v = input.value.trim();
    if (v === (f.for ?? "")) return close(back);
    save({ for: v || null }, back ? { focus: "[data-act=project]" } : {});
  };
  const input = h("input", { type: "text", class: "field for-field", hidden: true, value: f.for ?? "", placeholder: "for a project", "aria-label": "For a project", list: "project-options", autocomplete: "off", spellcheck: "false", maxlength: "80", onblur: () => input.isConnected && !input.hidden && done(false), onkeydown: (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      done(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    }
  } });
  const options = h("datalist", { id: "project-options" });
  input.addEventListener("focus", async () => {
    const r = await get("/api/projects").catch(() => ({ items: [] }));
    options.replaceChildren(...r.items.map((p) => h("option", { value: p })));
  }, { once: true });
  return [btn, input, options];
}

// Name, moment, project: the three facts a person would say, in that order. The context line may be a page with its address.
function whatBlock(f, save) {
  const ctx = contextOf(f);
  const host = f.source?.url ? sourceHost(f) : "";
  const same = ctx.text && ctx.text === f.title;
  const facts = [
    ctx.text && !same ? (ctx.href ? h("a", { href: ctx.href, target: "_blank", rel: "noopener noreferrer", class: "context-link" }, ctx.text) : ctx.text) : null,
    shortDate(f.captured_at),
    host && !(ctx.href && !same && new URL(ctx.href).host.replace(/^www\./, "") === host) ? h("a", { href: f.source.url, target: "_blank", rel: "noopener noreferrer", class: "src-link" }, host) : null,
  ].filter(Boolean);
  return h("div", { class: "loupe-what" }, [
    ["text", "prompt"].includes(f.type) && (f.sections?.text || f.title).trim() === f.title ? null : h("p", { class: "label loupe-title" }, f.title),
    h("p", { class: "meta loupe-kept" }, facts.flatMap((x, i) => (i ? [" · ", x] : [x]))),
    ...projectLine(f, save),
  ]);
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
          h("a", { href: `#/sheets/${encodeURIComponent(s.id)}` }, `${s.harness.replace(/-/g, " ")}, ${when}`),
          verdict ? h("span", { class: "meta" }, ` · ${verdict === "used" ? "used" : "not this"}`) : null,
        ]),
      );
    }
    holder.append(h("dt", {}, "handed to"), h("dd", {}, h("ul", { class: "handed", role: "list" }, lines)));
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
    toggle.textContent = open ? "less" : "more";
    text.textContent = open ? full : short;
    text.classList.toggle("is-full", open);
  } }, "more");
  wrap.append(toggle);
  return wrap;
}

// Everything operational, behind one closed disclosure. The choice to open it holds while stepping through frames.
let detailsOpen = false;
function detailsBlock(f, claudeRow) {
  const facts = h("dl", { class: "facts" });
  const said = wordsBlock(f.sections?.text_seen);
  if (said) facts.append(...kv("words in it", said));
  if (f.source?.url && f.type !== "video" && ["page", "screenshot", "image"].includes(f.type)) facts.append(...kv("original", fullMedia(f, { ask: "get full size" })));
  facts.append(
    ...kv("file", h("span", { class: "path", dataset: { path: "" } }, showPath(f.path)), " ", h("button", { type: "button", class: "link", dataset: { act: "copy-path" }, onclick: () => copyText(f.path).then(() => say("Copied.", { ms: 1400 })) }, "copy path")),
    ...kv("Claude", claudeRow),
  );
  const box = h("details", { class: "about", dataset: { about: "" }, open: detailsOpen || null }, [h("summary", {}, "details"), facts]);
  box.addEventListener("toggle", () => {
    detailsOpen = box.open;
  });
  handedOut(f, facts);
  return box;
}

export async function renderLoupe(layer, uid, ctx) {
  let f;
  try {
    f = await get(`/api/clips/${encodeURIComponent(uid)}`);
  } catch (e) {
    clear(layer);
    layer.append(
      h("div", { class: "view loupe", dataset: { view: "loupe" } }, [
        h("h1", { class: "vh", tabindex: "-1" }, "Image"),
        h("div", { class: "loupe-bar" }, backTo(ctx.from ?? "#/table", ctx.close)),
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
  const i = ctx.row.indexOf(f.uid);
  const bar = h("div", { class: "loupe-bar" }, [
    backTo(from, ctx.close),
    ctx.row.length > 1
      ? h("div", { class: "loupe-step", role: "group", "aria-label": "Next to this one" }, [
          iconButton("back", "Previous", () => ctx.step(-1), { disabled: i <= 0, dataset: { step: "prev" } }),
          iconButton("next", "Next", () => ctx.step(1), { disabled: i < 0 || i >= ctx.row.length - 1, dataset: { step: "next" } }),
        ])
      : null,
  ]);

  const side = h("div", { class: "loupe-side" });
  // `then` says where focus goes, and what the quiet line says and undoes.
  const save = async (body, then = {}) => {
    try {
      remember(applyAnswer(f, await patch(`/api/clips/${encodeURIComponent(f.uid)}`, body)));
      if (body.strips_add || body.strips_remove) dropStripCache();
      paint();
      if (then.focus) side.querySelector(then.focus)?.focus();
      if (then.add) openAdd(side, then.add);
      if (then.line) focusLine(side, then.line, then.at);
      if (then.said) say(then.said, { action: "undo", ms: 10_000, onaction: async () => {
        for (const step of [then.undo].flat()) {
          const b = typeof step === "function" ? step() : step;
          if (b && !(await save(b, { line: then.line, at: then.at }))) return;
        }
      } });
      return true;
    } catch (e) {
      say(e.message, { assertive: true });
      return false;
    }
  };
  function paint() {
    const claude = claudeParts(f, all);
    clear(side);
    const status = [];
    if (f.state === "failed") status.push(h("p", { class: "meta fail-line" }, "Couldn't develop. It is kept; taste doctor says why."));
    else if (isFresh(f)) {
      const stuck = Date.now() - Date.parse(f.captured_at) > STUCK_MS;
      status.push(h("p", { class: "meta developing-line" }, stuck ? ["still developing. If it never does: ", h("code", {}, "taste reindex --enrich-missing")] : "still developing"));
    }
    side.append(
      noteEditor(f),
      whatBlock(f, save),
      ...status,
      claude.mark,
      lookBlock(f, save),
      h("div", { class: "loupe-sort" }, [groupsBlock(f, all, save), tagsBlock(f)]),
      h("div", { class: "loupe-foot" }, [detailsBlock(f, claude.row), h("button", { type: "button", class: "word let-go", dataset: { act: "let-go" }, onclick: () => letGo(f.uid, { after: ctx.close }) }, "let go")]),
    );
  }
  paint();

  // A playing <video> can keep decoding after its node is gone until the DOM element is garbage collected; stop it now,
  // which matters when the owner steps through several video frames in a row (ctx.step).
  for (const v of layer.querySelectorAll("video")) {
    v.pause();
    v.removeAttribute("src");
    v.load();
  }
  clear(layer);
  const root = h("div", { class: "view loupe", dataset: { view: "loupe" } }, [h("h1", { class: "vh", tabindex: "-1" }, f.title), bar, h("div", { class: "loupe-grid" }, [mediaFor(f, () => renderLoupe(layer, uid, ctx)), side])]);
  layer.append(root);
  layer.scrollTop = 0;
  const first = !layer.dataset.shown;
  layer.dataset.shown = "1";
  if (first) flip(layer, ctx.originRect);
  announce(`${f.title}, ${f.type === "video" ? "clip" : f.type}`);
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
