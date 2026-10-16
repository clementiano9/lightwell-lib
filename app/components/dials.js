import { h } from "../dom.js";
import { dials, emit } from "../store.js";

// The slider reads left to right. Warm is the high value of the temperature dial, so its position is the value turned around.
const KINDS = {
  temperature: {
    name: "colour",
    label: "Colour, warm to cool",
    ends: ["warm", "cool"],
    off: "any colour",
    sign: -1,
    tip: "Slide to fade the frames that don't match. Colour runs warm to cool.",
    words: (d) => (d > 0 ? (d > 0.3 ? "warm" : "a little warm") : d < -0.3 ? "cool" : "a little cool"),
  },
  brightness: {
    name: "light",
    label: "Light, dusk to noon",
    ends: ["dusk", "noon"],
    off: "any light",
    sign: 1,
    tip: "Slide to fade the frames that don't match. Light runs dusk to noon.",
    words: (d) => (d > 0 ? (d > 0.3 ? "noon" : "a little bright") : d < -0.3 ? "dusk" : "a little dark"),
  },
};

const clamp = (v) => Math.min(1, Math.max(0, Math.round(v * 100) / 100));
const STEP = 0.1;

export class LwDial extends HTMLElement {
  connectedCallback() {
    if (this.input) return;
    const kind = this.getAttribute("kind");
    this.spec = KINDS[kind];
    if (!this.spec) return;
    this.kind = kind;
    this.title = this.spec.tip;
    this.input = h("input", {
      type: "range",
      min: "0",
      max: "1",
      step: "0.01",
      value: String(this.position(dials[kind])),
      "aria-label": this.spec.label,
      title: this.spec.tip,
      dataset: { dial: kind },
    });
    this.append(
      h("span", { class: "dial-name", "aria-hidden": "true" }, this.spec.name),
      h("span", { class: "dial-end is-start", "aria-hidden": "true" }, this.spec.ends[0]),
      this.input,
      h("span", { class: "dial-end is-end", "aria-hidden": "true" }, this.spec.ends[1]),
    );
    this.input.addEventListener("input", () => this.set(this.position(Number(this.input.value)), false, true));
    this.input.addEventListener("keydown", (e) => this.key(e));
    this.input.addEventListener("dblclick", () => this.set(0.5));
    this.paint();
  }

  // Slider position and dial value are the same number turned around for the temperature dial.
  position(v) {
    return this.spec.sign < 0 ? clamp(1 - v) : clamp(v);
  }

  get value() {
    return dials[this.kind];
  }

  set value(v) {
    this.set(Number(v));
  }

  // steps to the right (positive) as seen on the slider
  turn(amount, user = false) {
    this.set(this.value + this.spec.sign * amount, true, user);
  }

  set(v, writeInput = true, user = false) {
    const next = clamp(v);
    dials[this.kind] = next;
    if (writeInput) this.input.value = String(this.position(next));
    this.paint();
    emit("dials", { kind: this.kind, value: next, user });
  }

  paint() {
    const d = this.value - 0.5;
    const on = Math.abs(d) > 0.05;
    const words = on ? this.spec.words(d) : this.spec.off;
    this.toggleAttribute("data-set", on);
    if (on) this.dataset.side = this.position(this.value) < 0.5 ? "start" : "end";
    else delete this.dataset.side;
    this.input.setAttribute("aria-valuetext", words);
  }

  key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    let amount = 0;
    if (k === "ArrowRight" || k === "ArrowUp" || k === "]") amount = STEP;
    else if (k === "ArrowLeft" || k === "ArrowDown" || k === "[") amount = -STEP;
    else if (k === "PageUp") amount = 0.25;
    else if (k === "PageDown") amount = -0.25;
    else if (k === "Home") return this.finish(e, () => this.set(this.spec.sign < 0 ? 1 : 0, true, true));
    else if (k === "End") return this.finish(e, () => this.set(this.spec.sign < 0 ? 0 : 1, true, true));
    else if (k === "Backspace" || k === "Delete") return this.finish(e, () => this.set(0.5, true, true));
    else return;
    this.finish(e, () => this.turn(amount, true));
  }

  finish(e, fn) {
    e.preventDefault();
    fn();
  }
}

if (!customElements.get("lw-dial")) customElements.define("lw-dial", LwDial);

export function resetDials() {
  for (const el of document.querySelectorAll("lw-dial")) el.set(0.5);
}

export function nudge(kind, direction) {
  const el = document.querySelector(`lw-dial[kind="${kind}"]`);
  if (el) el.turn(direction * STEP, true);
}
