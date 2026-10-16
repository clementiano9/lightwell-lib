import { patch } from "../api.js";
import { announce, clear, h, icon, say } from "../dom.js";
import { applyAnswer, remember } from "../store.js";

const MAX = 7;

// Tags: seven at most. Owner tags are sticky; the eighth owner tag is refused in place.
export function tagsBlock(f, { onChange } = {}) {
  let cur = f;
  const wrap = h("div", { class: "tags-block" });
  const chips = h("div", { class: "tags", role: "list", "aria-label": "Tags" });
  const input = h("input", { type: "text", class: "tag-input", placeholder: "add a tag", "aria-label": "Add a tag", maxlength: "40", autocomplete: "off", spellcheck: "false" });
  const err = h("span", { class: "tag-error", role: "status", dataset: { tagError: "" } });
  const row = h("div", { class: "tag-add" }, input, err);
  wrap.append(chips, row);

  const refuse = (msg) => {
    err.textContent = msg;
    announce(msg);
  };

  const draw = () => {
    clear(chips);
    const owner = new Set(cur.tags_owner ?? []);
    for (const t of cur.tags ?? []) {
      chips.append(
        h("span", { class: `tag${owner.has(t) ? " is-owner" : ""}`, role: "listitem", dataset: { tag: t }, title: (cur.tags_why?.[t] ?? (owner.has(t) ? "my tag" : "")) || null }, [
          h("span", { class: "tag-text" }, t),
          h("button", { type: "button", class: "tag-x", "aria-label": `remove tag ${t}`, onclick: () => change({ tags_remove: [t] }) }, icon("not")),
        ]),
      );
    }
  };

  async function change(body) {
    err.textContent = "";
    try {
      const next = await patch(`/api/clips/${encodeURIComponent(cur.uid)}`, body);
      cur = applyAnswer({ ...cur }, next);
      remember(cur);
      draw();
      onChange?.(cur);
    } catch (e) {
      if (e.status === 409) refuse("seven at most");
      else say(e.message, { assertive: true });
    }
  }

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const t = input.value.trim().toLowerCase().replace(/\s+/g, " ");
      if (!t) return;
      if ((cur.tags_owner ?? []).length >= MAX && !(cur.tags_owner ?? []).includes(t)) {
        refuse("seven at most");
        return;
      }
      input.value = "";
      change({ tags_add: [t] });
    } else if (e.key === "Escape" && input.value) {
      input.value = "";
      err.textContent = "";
      e.stopPropagation();
    }
  });
  input.addEventListener("input", () => {
    if (err.textContent) err.textContent = "";
  });
  draw();
  return wrap;
}
