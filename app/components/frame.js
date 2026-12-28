import { h, icon } from "../dom.js";
import { playable, watchClip } from "./clips.js";
import { learned } from "./wall.js";
import { aspectOf, setAspect } from "../aspect.js";
import { frameName, isFresh, sourceHost } from "../fmt.js";
import { dimmed, frames, local, remember } from "../store.js";

// Which frames were latent or developing the last time this browser looked, so a frame that finished since then develops once on open.
const finishes = local.get("finish", {});
let finishDirty = false;
export function noteFinishes(list) {
  for (const f of list) {
    const was = finishes[f.uid];
    f._wasFresh = was === "fresh";
    const now = isFresh(f) ? "fresh" : "done";
    if (was !== now) {
      finishes[f.uid] = now;
      finishDirty = true;
    }
  }
  if (finishDirty) {
    const keys = Object.keys(finishes);
    if (keys.length > 4000) for (const k of keys.slice(0, keys.length - 3000)) delete finishes[k];
    local.set("finish", finishes);
    finishDirty = false;
  }
}

const pictureOf = (f, btn, lazy) => {
  const img = h("img", { alt: "", src: f.urls.thumb, loading: lazy ? "lazy" : null, decoding: "async", draggable: "false" });
  img.addEventListener("load", () => {
    if (!img.naturalWidth || !setAspect(f.uid, img.naturalWidth / img.naturalHeight)) return;
    btn.style.setProperty("--ar", aspectOf(f));
    learned(btn);
  });
  return img;
};

// Words and voice have no picture, so the print shows what they are.
const wave = (f) => {
  let n = 7;
  for (const c of f.uid) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return h("span", { class: "wave", "aria-hidden": "true" }, Array.from({ length: 17 }, (_, i) => {
    n = (Math.imul(n, 1103515245) + 12345) >>> 0;
    return h("i", { style: { height: `${Math.round(6 + (n % 34) * Math.sin(((i + 1) / 18) * Math.PI))}px` } });
  }));
};

function markClip(btn, f) {
  if (f.type !== "video" || f.state === "latent" || btn.querySelector(".corner")) return;
  if (playable(f)) {
    btn.dataset.clip = "";
    btn.append(h("span", { class: "corner", "aria-hidden": "true" }, icon("play")));
    watchClip(btn);
  } else if (f.source?.url) btn.append(h("span", { class: "corner", "aria-hidden": "true" }, icon("out")));
}

// One print: a button, because every frame opens the image page. Latent frames are matte and carry no label.
export function frameButton(f, { row = "", extra = {} } = {}) {
  remember(f);
  const state = f.state ?? "fixed";
  const showImage = state !== "latent" && f.urls?.thumb;
  const btn = h("button", {
    type: "button",
    class: "frame",
    tabindex: "-1",
    "aria-label": frameName(f, { dimmed: dimmed(f) }),
    dataset: { frame: f.uid, state, row, type: f.type, ...extra },
    style: { "--ar": aspectOf(f) },
  });
  if (showImage) {
    btn.append(pictureOf(f, btn, true));
    if (f._wasFresh && state === "fixed") {
      btn.classList.add("developing-in");
      requestAnimationFrame(() => requestAnimationFrame(() => btn.classList.remove("developing-in")));
    }
  } else if (f.type === "voice" || f.type === "audio") btn.append(wave(f));
  else if (["text", "prompt", "file"].includes(f.type) || state === "fixed") btn.append(h("span", { class: "said", "aria-hidden": "true" }, f.title));
  else if (state === "latent" && sourceHost(f)) btn.append(h("span", { class: "dom", "aria-hidden": "true" }, sourceHost(f)));
  markClip(btn, f);
  if (state === "failed") btn.append(failedWords());
  if (dimmed(f)) btn.classList.add("dim");
  return btn;
}

// The one state that speaks: the veil and red foot rule are the finish, these words say what happened.
const failedWords = () => h("span", { class: "dom fail", "aria-hidden": "true" }, "couldn't develop");

export function frameItem(f, opts) {
  return h("li", { class: "frame-item" }, frameButton(f, opts));
}

// Finish changes in place (LS-04): same node, new state, image swapped when the thumbnail arrives.
export function refinish(btn, f) {
  remember(f);
  const state = f.state ?? "fixed";
  if (btn.dataset.state === state && btn.querySelector("img") && f.urls?.thumb) return;
  btn.dataset.state = state;
  btn.setAttribute("aria-label", frameName(f, { dimmed: btn.classList.contains("dim") }));
  btn.querySelector(".dom")?.remove();
  if (state !== "latent" && f.urls?.thumb && !btn.querySelector("img")) {
    btn.querySelector(".said")?.remove();
    btn.prepend(pictureOf(f, btn, false));
  }
  markClip(btn, f);
  if (state === "failed") btn.append(failedWords());
}

export function applyDimming(root = document) {
  for (const btn of root.querySelectorAll("button.frame[data-frame]")) {
    const f = frames.get(btn.dataset.frame);
    if (!f) continue;
    const dim = dimmed(f);
    if (btn.classList.contains("dim") !== dim) {
      btn.classList.toggle("dim", dim);
      btn.setAttribute("aria-label", frameName(f, { dimmed: dim }));
    }
  }
}

export function initRoving(root) {
  for (const list of root.querySelectorAll("ul.wall, ul.lead-frame, ul.one")) {
    list.querySelectorAll("button.frame").forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });
  }
}
