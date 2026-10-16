import { copyText, h, say } from "../dom.js";
import { hexOf } from "../fmt.js";

// Swatches only. The hex shows on hover or focus, is the button's name, and copies on click.
export function hexRow(f) {
  const list = f.palette ?? [];
  if (!list.length) return null;
  return h(
    "div",
    { class: "hexes", role: "group", "aria-label": "Palette" },
    list.map((c) => {
      const hex = hexOf(c);
      return h("button", {
        type: "button",
        class: "hex",
        dataset: { hex },
        "aria-label": `colour ${hex}, copy`,
        onclick: () => copyText(`#${hex}`).then(() => say(`Copied #${hex}.`, { ms: 1400 })),
      }, [h("i", { class: "chip-sw", style: { background: `#${hex}` } }), h("span", { class: "hex-tip", "aria-hidden": "true" }, hex)]);
    }),
  );
}
