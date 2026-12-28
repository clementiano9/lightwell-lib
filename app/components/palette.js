import { copyText, h, say } from "../dom.js";
import { hexOf } from "../fmt.js";
import { adder, cross } from "./add.js";

const MAX = 6;

// Swatches only. The hex is the tip, is part of the name, and copies on click. With `change` each swatch can go and one can be added.
export function hexRow(f, { change, remove } = {}) {
  const list = (f.palette ?? []).map(hexOf);
  if (!list.length && !change) return null;
  const row = h("div", { class: "hexes", role: "group", "aria-label": "Palette", dataset: { line: "colour" } }, list.map((hex, i) =>
    h("span", { class: "hex-item" }, [
      h("button", {
        type: "button",
        class: "hex",
        dataset: { hex, tip: `#${hex}` },
        "aria-label": `colour ${hex}, copy`,
        onclick: () => copyText(`#${hex}`).then(() => say(`Copied #${hex}.`, { ms: 1400 })),
      }, h("i", { class: "chip-sw", style: { background: `#${hex}` } })),
      remove ? cross(`Remove colour ${hex}`, () => remove(list.filter((_, j) => j !== i).map((x) => `#${x}`), hex, i), { class: "x-quiet" }) : null,
    ]),
  ));
  if (change && list.length < MAX) {
    row.append(...adder("colour", "Add a colour", { class: "hex-field", placeholder: "#hex", maxlength: "7", submit: (v) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(v);
      if (!m) return say("Six hex digits, such as #c98b5b.");
      if (!list.includes(m[1].toLowerCase())) change([...list, m[1].toLowerCase()].map((x) => `#${x}`));
    } }));
  }
  return row;
}
