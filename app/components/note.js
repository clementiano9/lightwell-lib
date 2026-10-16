import { patch } from "../api.js";
import { debounce, h, say } from "../dom.js";
import { applyAnswer, remember } from "../store.js";

// The owner's pencil line. One textarea, always editable; every change reaches the file well inside a second.
export function noteEditor(f, { label = "Note", placeholder = "add a line" } = {}) {
  let saved = f.note ?? "";
  const ta = h("textarea", { class: "note-input", rows: "1", placeholder, "aria-label": label, spellcheck: "true", dataset: { note: "" } });
  ta.value = saved;
  const fit = () => {
    ta.style.setProperty("height", "auto");
    ta.style.setProperty("height", `${ta.scrollHeight}px`);
  };
  const save = async () => {
    const value = ta.value.replace(/\s+$/, "");
    if (value === saved) return;
    try {
      const next = await patch(`/api/clips/${encodeURIComponent(f.uid)}`, { note: value || null });
      saved = next.note ?? "";
      remember(applyAnswer({ ...f }, next));
    } catch (e) {
      say(e.message, { assertive: true });
    }
  };
  const later = debounce(save, 450);
  ta.addEventListener("input", () => {
    fit();
    later();
  });
  ta.addEventListener("blur", () => later.flush());
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      ta.value = saved;
      fit();
      ta.blur();
      e.stopPropagation();
    }
  });
  queueMicrotask(fit);
  requestAnimationFrame(fit);
  const wrap = h("div", { class: "note-edit" }, ta);
  wrap.flush = () => later.flush();
  return wrap;
}
