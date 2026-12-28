import { patch } from "../api.js";
import { announce, h, say } from "../dom.js";

const words = (s) => s.split(/\s+/).filter(Boolean).length;

// "Why here": ten words at most, the owner's to edit. Saving writes strips/<slug>.md.
// `onClose(back)` runs when the field is done with; `back` when the keyboard ended it.
export function fixerEditor(strip, { onSaved, onClose } = {}) {
  let saved = strip.fixer ?? "";
  const input = h("input", {
    type: "text",
    class: "fixer-input",
    value: saved,
    placeholder: "why here, in under ten words",
    "aria-label": "Why here",
    maxlength: "200",
    spellcheck: "true",
    dataset: { fixer: "" },
  });
  const msg = h("span", { class: "meta", role: "status" });
  async function save() {
    const value = input.value.trim();
    if (value === saved) return true;
    if (words(value) > 10) {
      msg.textContent = "ten words at most";
      return false;
    }
    msg.textContent = "";
    try {
      const info = await patch(`/api/strips/${encodeURIComponent(strip.slug)}`, { fixer: value || null });
      saved = info.fixer ?? "";
      strip.fixer = info.fixer;
      onSaved?.(info);
      announce("Saved.");
      return true;
    } catch (e) {
      say(e.message, { assertive: true });
    }
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save().then((ok) => ok && onClose?.(true));
    } else if (e.key === "Escape") {
      input.value = saved;
      msg.textContent = "";
      e.stopPropagation();
      if (onClose) onClose(true);
      else input.blur();
    }
  });
  input.addEventListener("blur", () => save().then((ok) => ok && onClose?.(false)));
  input.addEventListener("input", () => {
    msg.textContent = words(input.value) > 10 ? "ten words at most" : "";
  });
  return h("div", { class: "fixer-edit" }, [input, msg]);
}
