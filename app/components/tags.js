import { patch } from "../api.js";
import { announce, clear, h, say } from "../dom.js";
import { applyAnswer, remember } from "../store.js";
import { adder, cross, focusLine } from "./add.js";

const MAX = 7;

// Tags: seven at most, each in a border because each can go. The reason for one shows on hover, focus and click. Owner tags are sticky and have the stronger border.
export function tagsBlock(f, { onChange } = {}) {
  let cur = f;
  const err = h("span", { class: "tag-error", role: "status", dataset: { tagError: "" } });
  const chips = h("div", { class: "chip-set tags", role: "list", "aria-label": "Tags" });
  const add = adder("tag", "Add a tag", { class: "tag-input", placeholder: "tag", maxlength: "40", oninput: () => (err.textContent = ""), onclear: () => (err.textContent = ""), submit: (v, input) => {
    const t = v.toLowerCase().replace(/\s+/g, " ");
    const own = cur.tags_owner ?? [];
    if (own.length >= MAX && !own.includes(t)) return refuse("seven at most");
    input.value = "";
    change({ tags_add: [t] });
  } });
  const wrap = h("div", { class: "chip-set tags-block", dataset: { line: "tag" } }, [chips, ...add, err]);

  const refuse = (msg) => {
    err.textContent = msg;
    announce(msg);
  };

  const draw = () => {
    clear(chips);
    const owner = new Set(cur.tags_owner ?? []);
    (cur.tags ?? []).forEach((t, i) => {
      const why = cur.tags_why?.[t] ?? (owner.has(t) ? "my own tag" : "");
      chips.append(
        h("span", { class: `chip tag${owner.has(t) ? " is-owner" : ""}`, role: "listitem", dataset: { tag: t } }, [
          why
            ? h("button", { type: "button", class: "tag-text", "aria-description": why, dataset: { tip: why, tipClick: "" } }, t)
            : h("span", { class: "tag-text" }, t),
          cross(`Remove tag ${t}`, async () => {
            if (!(await change({ tags_remove: [t] }))) return;
            focusLine(wrap.parentElement, "tag", i);
            say(`Removed ${t}.`, { action: "undo", ms: 10_000, onaction: () => change({ tags_add: [t] }) });
          }, { class: "tag-x" }),
        ]),
      );
    });
  };

  async function change(body) {
    err.textContent = "";
    try {
      const next = await patch(`/api/clips/${encodeURIComponent(cur.uid)}`, body);
      cur = applyAnswer(cur, next);
      remember(cur);
      draw();
      onChange?.(cur);
      return true;
    } catch (e) {
      if (e.status === 409) refuse("seven at most");
      else say(e.message, { assertive: true });
      return false;
    }
  }

  draw();
  return wrap;
}
