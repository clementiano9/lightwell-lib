import { h, say } from "../dom.js";

let n = 0;
// One of a few words: a radio group drawn as words, the chosen one on a quiet fill. `onpick` may refuse by throwing; the old choice comes back.
export function choice(name, options, current, onpick) {
  const id = `seg-${name.replace(/\s+/g, "-")}`;
  const group = `${id}-${++n}`;
  let value = current;
  const wrap = h("div", { class: "words-seg", role: "radiogroup", "aria-label": name, dataset: { choice: id } }, options.map(([v, label]) =>
    h("label", { class: "seg-opt" }, [
      h("input", { type: "radio", name: group, value: String(v), checked: v === current || null, onchange: async () => {
        try {
          await onpick(v);
          value = v;
        } catch (e) {
          say(e.message, { assertive: true });
          for (const i of wrap.querySelectorAll("input")) i.checked = i.value === String(value);
        }
      } }),
      h("span", {}, label),
    ]),
  ));
  return wrap;
}
