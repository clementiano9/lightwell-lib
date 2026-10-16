import { patch } from "../api.js";
import { announce, h, say } from "../dom.js";

const words = (s) => s.split(/\s+/).filter(Boolean).length;

// "Why here": ten words at most, the owner's to edit. Saving writes strips/<slug>.md.
export function fixerEditor(strip, { onSaved } = {}) {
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
    if (value === saved) return;
    if (words(value) > 10) {
      msg.textContent = "ten words at most";
      return;
    }
    msg.textContent = "";
    try {
      const info = await patch(`/api/strips/${encodeURIComponent(strip.slug)}`, { fixer: value || null });
      saved = info.fixer ?? "";
      strip.fixer = info.fixer;
      onSaved?.(info);
      announce("Saved.");
    } catch (e) {
      say(e.message, { assertive: true });
    }
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") {
      input.value = saved;
      msg.textContent = "";
      input.blur();
      e.stopPropagation();
    }
  });
  input.addEventListener("blur", save);
  input.addEventListener("input", () => {
    msg.textContent = words(input.value) > 10 ? "ten words at most" : "";
  });
  return h("div", { class: "fixer-edit" }, [input, msg]);
}
