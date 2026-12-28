const SVG_NS = "http://www.w3.org/2000/svg";

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// Every string goes in as a text node: titles and notes come from web pages and are never trusted as markup.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style") {
        for (const [p, val] of Object.entries(v)) el.style.setProperty(p, String(val));
      } else if (k === "dataset") {
        for (const [p, val] of Object.entries(v)) {
          if (val !== undefined && val !== null && val !== false) el.dataset[p] = val === true ? "" : String(val);
        }
      } else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, String(v));
    }
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const k of kids) {
    if (k === undefined || k === null || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export function icon(name, cls = "") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", cls ? `ic ${cls}` : "ic");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function link(label, onclick, props = {}) {
  return h("button", { type: "button", class: "link", onclick, ...props }, label);
}

export function quiet(label, onclick, props = {}) {
  const { ic, ...rest } = props;
  return h("button", { type: "button", class: "quiet", onclick, ...rest }, ic ? icon(ic) : null, label);
}

// An icon with a name: the name is what assistive technology reads and what the tip shows.
export function iconButton(name, label, onclick, { class: cls = "", ...props } = {}) {
  return h("button", { type: "button", class: `ib ${cls}`.trim(), "aria-label": label, onclick, ...props }, icon(name));
}

let liveTimer = 0;
export function announce(message, assertive = false) {
  const el = document.getElementById(assertive ? "live-a" : "live");
  if (!el) return;
  el.textContent = "";
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    el.textContent = message;
  }, 40);
}

let quietTimer = 0;
// A small line at the corner: copied, let go (with undo), refusals. Never a modal, never stacked.
export function say(message, { action, onaction, ms = 3200, assertive = false } = {}) {
  const el = document.getElementById("quiet");
  if (!el) return;
  clear(el);
  el.append(h("span", { class: "quiet-text" }, message));
  if (action) {
    el.append(
      h("button", { type: "button", class: "link", onclick: () => {
        hideSay();
        onaction?.();
      } }, action),
    );
  }
  el.hidden = false;
  announce(message, assertive);
  clearTimeout(quietTimer);
  quietTimer = setTimeout(hideSay, ms);
}

let markTimer = 0;
let markOut = 0;
// The kept mark: the same tile the hotkey shows, a latent print and two words, bottom-right. In 160ms, held, out in 400ms.
export function keptMark(label = "kept · fresh", { ms = 2200 } = {}) {
  const el = document.getElementById("mark");
  if (!el) return;
  clearTimeout(markTimer);
  clearTimeout(markOut);
  el.replaceChildren(h("span", { class: "mark-thumb" }), h("span", { class: "mark-text" }, label));
  el.classList.remove("leaving");
  el.hidden = false;
  el.style.animation = "none";
  void el.offsetWidth;
  el.style.animation = "";
  announce(label);
  const out = Math.round(parseFloat(getComputedStyle(el).transitionDuration) * 1000) || 0;
  markTimer = setTimeout(() => el.classList.add("leaving"), Math.max(0, ms - out));
  markOut = setTimeout(() => {
    el.hidden = true;
    el.classList.remove("leaving");
  }, ms);
}

export function hideSay() {
  const el = document.getElementById("quiet");
  if (el) el.hidden = true;
  clearTimeout(quietTimer);
}

export function debounce(fn, ms) {
  let t = 0;
  const run = (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
  run.flush = (...a) => {
    clearTimeout(t);
    fn(...a);
  };
  run.cancel = () => clearTimeout(t);
  return run;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true, () => legacyCopy(text));
  return Promise.resolve(legacyCopy(text));
}

function legacyCopy(text) {
  const ta = h("textarea", { class: "vh", "aria-hidden": "true", tabindex: "-1" });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
