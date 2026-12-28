import { h, icon } from "../dom.js";

// The one back control. A string target leaves by route (an anchor), a function runs in place (a button).
// It shows the place as one word; the name says the whole thing.
export function backControl(place, target, name = `Back to ${place}`) {
  const kids = [icon("back"), place];
  return typeof target === "string" ? h("a", { href: target, class: "back", "aria-label": name }, kids) : h("button", { type: "button", class: "back", "aria-label": name, onclick: target }, kids);
}
