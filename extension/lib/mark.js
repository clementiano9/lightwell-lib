// The confirmation mark. `renderMark` is injected into the page with chrome.scripting.executeScript, so it must stay
// self-contained: no imports, no closure variables. Styles are set through the CSSOM because a page CSP can block
// <style> elements and style attributes but not property assignment.

export function renderMark(spec) {
  const HOLD_MS = 6000; // long enough to decide on a line
  const prior = document.getElementById("lightwell-mark");
  if (prior) prior.remove();

  const ok = spec.ok !== false;
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const c = dark
    ? { glass: "#2A2521", rule: "#3B342E", ink: "#EDE4D6", ink2: "#B9AE9F", latent: "#4A423B", pencil: "#A9B6C2", failed: "#D08673" }
    : { glass: "#F8F0EB", rule: "#DBCDC4", ink: "#2C2624", ink2: "#5F5450", latent: "#D1C5BD", pencil: "#4A5A6A", failed: "#8A3B2F" };

  const set = (el, rules) => {
    for (const k of Object.keys(rules)) el.style.setProperty(k, rules[k]);
    return el;
  };
  const font = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';

  const host = document.createElement("lightwell-mark");
  host.id = "lightwell-mark";
  host.dataset.lightwell = ok ? "kept" : "failed";
  set(host, { all: "initial", position: "fixed", right: "16px", bottom: "16px", "z-index": "2147483647", display: "block" });
  const root = host.attachShadow({ mode: "open" });

  const tile = set(document.createElement("div"), {
    display: "flex",
    "align-items": "center",
    gap: "10px",
    padding: "8px 12px 8px 8px",
    background: c.glass,
    border: `1px solid ${c.rule}`,
    "border-bottom": ok ? `1px solid ${c.rule}` : `2px solid ${c.failed}`,
    "border-radius": "4px",
    "box-shadow": "0 1px 0 rgba(44, 38, 36, 0.06)",
    font: `500 12px/16px ${font}`,
    "letter-spacing": "0.01em",
    color: c.ink,
    "max-width": "320px",
    "box-sizing": "border-box",
  });
  tile.setAttribute("role", "status");
  tile.setAttribute("aria-live", "polite");
  tile.setAttribute("aria-atomic", "true");

  const frame = set(document.createElement("div"), { width: "36px", height: "36px", "flex-shrink": "0", "border-radius": "2px", background: c.latent, overflow: "hidden", border: `1px solid ${c.rule}`, "box-sizing": "border-box" });
  if (spec.thumb) {
    const img = set(document.createElement("img"), { width: "100%", height: "100%", "object-fit": "cover", display: "block", filter: "grayscale(1) contrast(0.92)" });
    img.alt = "";
    img.src = spec.thumb;
    frame.append(img);
  }

  const text = set(document.createElement("div"), { display: "flex", "flex-direction": "column", gap: "2px", "min-width": "0" });
  const label = set(document.createElement("span"), { color: ok ? c.ink : c.failed });
  text.append(label);

  let note = null;
  if (ok && spec.uid) {
    note = set(document.createElement("button"), {
      all: "unset",
      cursor: "pointer",
      font: `italic 400 12px/16px ui-serif, "Iowan Old Style", Georgia, serif`,
      color: c.pencil,
      "text-align": "left",
    });
    note.type = "button";
    note.textContent = "add a line";
    text.append(note);
  }

  tile.append(frame, text);
  root.append(tile);
  document.documentElement.append(host);
  host.dataset.shownAt = String(Date.now());
  queueMicrotask(() => {
    label.textContent = spec.label;
  });

  const enter = tile.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: reduce ? 0 : 160, easing: "cubic-bezier(0, 0, 0.2, 1)", fill: "both" });
  let holding = false;
  let timer = 0;
  const leave = () => {
    const out = tile.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduce ? 120 : 400, easing: "cubic-bezier(0, 0, 0.2, 1)", fill: "forwards" });
    out.onfinish = () => host.remove();
  };
  const arm = () => {
    clearTimeout(timer);
    if (ok) timer = setTimeout(() => (holding ? arm() : leave()), HOLD_MS);
  };
  enter.onfinish = arm;
  tile.addEventListener("pointerenter", () => (holding = true));
  tile.addEventListener("pointerleave", () => {
    holding = false;
    arm();
  });
  if (!ok) tile.addEventListener("click", () => host.remove());

  if (note) {
    note.addEventListener("click", () => {
      holding = true;
      const input = set(document.createElement("input"), {
        all: "unset",
        width: "200px",
        font: `italic 400 12px/16px ui-serif, "Iowan Old Style", Georgia, serif`,
        color: c.pencil,
        "border-bottom": `1px solid ${c.rule}`,
      });
      input.type = "text";
      input.maxLength = 2000;
      input.setAttribute("aria-label", "add a line");
      note.replaceWith(input);
      input.focus();
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter" && input.value.trim()) {
          chrome.runtime.sendMessage({ type: "lightwell:note", uid: spec.uid, text: input.value.trim() });
          holding = false;
          leave();
        } else if (e.key === "Escape") {
          holding = false;
          leave();
        }
      });
    });
  }
  return host.dataset.shownAt;
}

// Page metadata the message wants. Injected like renderMark; null when the page refuses injection.
export function readPageMeta() {
  const og = document.querySelector('meta[property="og:image"]');
  return { ogImage: og && og.content ? og.content : "" };
}

// Service worker side: JPEG data URL -> {full, small} base64 strings, resized with OffscreenCanvas.
export async function shrinkShot(dataUrl, fullSide = 640, smallSide = 96) {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const encode = async (side, quality) => {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
    const out = await canvas.convertToBlob({ type: "image/jpeg", quality });
    const bytes = new Uint8Array(await out.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const result = { full: await encode(fullSide, 0.8), small: await encode(smallSide, 0.6) };
  bitmap.close();
  return result;
}
