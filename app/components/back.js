import { h, icon } from "../dom.js";

// The one back control. A string target leaves by route (an anchor), a function runs in place (a button).
export function backControl(label, target) {
  const kids = [icon("back"), label];
  return typeof target === "string" ? h("a", { href: target, class: "back" }, kids) : h("button", { type: "button", class: "back", onclick: target }, kids);
}
