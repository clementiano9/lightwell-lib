import { h, icon } from "../dom.js";

// The small actions of an editable line: a cross that takes one away, a plus that opens the field in its own place.
export const cross = (label, onclick, props = {}) => h("button", { type: "button", "aria-label": label, onclick, ...props, class: `x ${props.class ?? ""}`.trim(), dataset: { tip: "Remove", ...props.dataset } }, icon("not"));

// `submit(value)` runs on Enter. Esc, Enter with nothing typed, and leaving it empty put the plus back.
export function adder(name, label, { submit, onclear, word, ...props }) {
  const plus = h("button", { type: "button", class: "x plus", "aria-label": label, dataset: { add: name, tip: label, word: word ?? name }, onclick: () => {
    plus.hidden = true;
    input.hidden = false;
    input.focus();
  } }, icon("plus"));
  const close = (back) => {
    if (input.hidden) return;
    input.value = "";
    onclear?.();
    plus.hidden = false;
    if (back) plus.focus();
    input.hidden = true;
  };
  const input = h("input", { type: "text", autocomplete: "off", spellcheck: "false", maxlength: "80", "aria-label": label, ...props, class: `field ${props.class ?? ""}`.trim(), hidden: true, onblur: () => input.value.trim() || close(false), onkeydown: (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const v = input.value.trim();
      if (v) submit(v, input);
      else close(true);
    }
  } });
  return [plus, input];
}

// After one is added the field is open again for the next; when the line is full, focus goes to its last cross.
export function openAdd(root, name) {
  const plus = root.querySelector(`[data-add="${name}"]`);
  if (plus) plus.click();
  else [...root.querySelectorAll(`[data-line="${name}"] .x`)].at(-1)?.focus();
}

// After one is taken away focus goes to the cross that took its place, or else to the plus.
export function focusLine(root, name, i) {
  const line = root.querySelector(`[data-line="${name}"]`);
  const all = [...(line?.querySelectorAll(".x:not(.plus)") ?? [])];
  (all[Math.min(i, all.length - 1)] ?? line?.querySelector(".plus"))?.focus({ preventScroll: true });
}
