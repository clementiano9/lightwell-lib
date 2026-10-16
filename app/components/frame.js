import { h } from "../dom.js";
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

// One print: a button, because every frame opens the loupe. Latent frames are matte and carry no label.
export function frameButton(f, { row = "", extra = {} } = {}) {
  remember(f);
  const state = f.state ?? "fixed";
  const showImage = state !== "latent" && f.urls?.thumb;
  const btn = h(
    "button",
    {
      type: "button",
      class: "frame",
      tabindex: "-1",
      "aria-label": frameName(f, { dimmed: dimmed(f) }),
      dataset: { frame: f.uid, state, row, type: f.type, ...extra },
      style: { "--ar": aspectOf(f) },
    },
  );
  if (showImage) {
    const img = h("img", { alt: "", src: f.urls.thumb, loading: "lazy", decoding: "async", draggable: "false" });
    img.addEventListener("load", () => {
      if (img.naturalWidth && setAspect(f.uid, img.naturalWidth / img.naturalHeight)) btn.style.setProperty("--ar", aspectOf(f));
    });
    btn.append(img);
    if (f._wasFresh && state === "fixed") {
      btn.classList.add("developing-in");
      requestAnimationFrame(() => requestAnimationFrame(() => btn.classList.remove("developing-in")));
    }
  } else if (state === "latent") {
    const host = sourceHost(f);
    if (host) btn.append(h("span", { class: "dom", "aria-hidden": "true" }, host));
  }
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
    const img = h("img", { alt: "", src: f.urls.thumb, decoding: "async", draggable: "false" });
    img.addEventListener("load", () => {
      if (img.naturalWidth && setAspect(f.uid, img.naturalWidth / img.naturalHeight)) btn.style.setProperty("--ar", aspectOf(f));
    });
    btn.prepend(img);
  }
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
  for (const list of root.querySelectorAll("ul.row, ul.grid, ul.lead-frame")) {
    const btns = list.querySelectorAll("button.frame");
    btns.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });
  }
}
