import { get, pages, patch } from "../api.js";
import { probe } from "../aspect.js";
import { backControl } from "../components/back.js";
import { fixerEditor } from "../components/fixer.js";
import { frameItem } from "../components/frame.js";
import { announce, copyText, h, icon, say } from "../dom.js";
import { hexOf } from "../fmt.js";
import { emit, remember } from "../store.js";
import { dropStripCache } from "./loupe.js";

const MAX_PINNED = 7;

async function renumber(slug, dir) {
  const all = (await get("/api/strips")).items.filter((s) => s.pinned).sort((a, b) => a.order - b.order);
  const i = all.findIndex((s) => s.slug === slug);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= all.length) return false;
  [all[i], all[j]] = [all[j], all[i]];
  for (let k = 0; k < all.length; k++) if (all[k].order !== k) await patch(`/api/strips/${encodeURIComponent(all[k].slug)}`, { order: k });
  return true;
}

function styleGuide(p) {
  const d = p?.patch;
  if (!d || (!d.palette?.length && !d.mood?.length && !d.type && !d.avoid)) return null;
  const rows = [];
  if (d.palette?.length) {
    rows.push(h("b", {}, "palette"), h("span", { class: "pal-row" }, d.palette.map((c) => h("span", { class: "hex-static" }, [h("i", { class: "chip-sw", style: { background: c } }), h("span", {}, hexOf(c))]))));
  }
  if (d.mood?.length) rows.push(h("b", {}, "mood"), h("span", {}, d.mood.join(", ")));
  if (d.type) rows.push(h("b", {}, "type"), h("span", {}, d.type));
  if (d.avoid) rows.push(h("b", {}, "avoid"), h("span", {}, d.avoid));
  return h("section", { class: "patch", dataset: { patch: "" }, "aria-labelledby": "sg" }, [h("h2", { class: "label patch-title", id: "sg" }, "style guide"), h("div", { class: "patch-grid" }, rows)]);
}

export async function render({ id: slug, params }) {
  const root = h("div", { class: "view group-view", dataset: { view: "group", strip: slug } });
  let info;
  try {
    info = await get(`/api/strips/${encodeURIComponent(slug)}`);
  } catch (e) {
    root.append(h("div", { class: "sweep-bar" }, backControl("back to the table", "#/table")), h("h1", { class: "page-title" }, "Group"), h("p", { class: "note" }, e.status === 404 ? "I don't have a group called that." : e.message));
    return root;
  }
  root.dataset.title = info.title;
  const members = await pages("/api/clips", { strip: slug }, 1000);
  members.sort((a, b) => (a.captured_at < b.captured_at ? -1 : a.captured_at > b.captured_at ? 1 : 0));
  members.forEach(remember);
  await probe(members.slice(0, 60), 300);
  const regroup = params?.get("regroup") === "1";
  const patchData = await get(`/api/patch?strip=${encodeURIComponent(slug)}`).catch(() => null);

  const freq = new Map();
  for (const f of members) for (const t of f.tags ?? []) freq.set(t, (freq.get(t) ?? 0) + 1);
  const tags = [...freq].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t);

  const title = h("h1", { class: "page-title group-title", tabindex: "-1" }, info.title);
  const pinBtn = h("button", { type: "button", class: "quiet", dataset: { act: "pin" } });
  // Reuses the next chevron rather than drawing a new glyph: rotated -90/+90deg it already reads as up/down.
  const up = h("button", { type: "button", class: "quiet", dataset: { act: "move-up" }, "aria-label": `move ${info.title} up on the table` }, [icon("next"), "move up"]);
  const down = h("button", { type: "button", class: "quiet", dataset: { act: "move-down" }, "aria-label": `move ${info.title} down on the table` }, [icon("next"), "move down"]);
  const paintPin = () => {
    pinBtn.replaceChildren(icon("pin"), info.pinned ? "unpin" : "pin to the table");
    up.hidden = !info.pinned;
    down.hidden = !info.pinned;
  };
  paintPin();
  pinBtn.addEventListener("click", async () => {
    try {
      if (!info.pinned) {
        const pinned = (await get("/api/strips")).items.filter((s) => s.pinned);
        if (pinned.length >= MAX_PINNED) {
          say("The table holds seven. Unpin one to make room.");
          return;
        }
      }
      const next = await patch(`/api/strips/${encodeURIComponent(slug)}`, { pinned: !info.pinned });
      info = next;
      dropStripCache();
      paintPin();
      announce(info.pinned ? "Pinned to the table, at the bottom." : `Unpinned. ${info.title} is in Deep.`);
      emit("pinned-changed");
    } catch (e) {
      say(e.message, { assertive: true });
    }
  });
  const move = (dir) => async () => {
    try {
      if (await renumber(slug, dir)) {
        dropStripCache();
        emit("pinned-changed");
        announce(`${info.title} moved ${dir < 0 ? "up" : "down"}.`);
      }
    } catch (e) {
      say(e.message, { assertive: true });
    }
  };
  up.addEventListener("click", move(-1));
  down.addEventListener("click", move(1));

  const rename = h("button", { type: "button", class: "link", dataset: { act: "rename" }, "aria-label": `rename ${info.title}` }, "rename");
  rename.addEventListener("click", () => {
    const input = h("input", { class: "rename rename-title", type: "text", value: info.title, "aria-label": "Group name", maxlength: "80" });
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const t = input.value.trim();
      input.replaceWith(title);
      if (save && t && t !== info.title) {
        try {
          info = await patch(`/api/strips/${encodeURIComponent(slug)}`, { title: t });
          title.textContent = info.title;
          dropStripCache();
          emit("pinned-changed");
        } catch (e) {
          say(e.message, { assertive: true });
        }
      }
      rename.focus();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    title.replaceWith(input);
    input.focus();
    input.select();
  });

  root.append(
    h("div", { class: "group-bar" }, [backControl("back to the table", "#/table"), h("div", { class: "group-actions" }, [up, down, pinBtn])]),
    h("div", { class: "group-head" }, [title, rename]),
    h("div", { class: "group-why" }, [h("span", { class: "label" }, "why here"), fixerEditor(info)]),
  );
  if (tags.length) root.append(h("p", { class: "meta group-tags" }, tags.join(" · ")));

  const introTa = h("textarea", { class: "note-input group-intro", rows: "1", placeholder: "add a line about this group", "aria-label": "About this group", dataset: { note: "" } });
  introTa.value = info.intro ?? "";
  let savedIntro = info.intro ?? "";
  const fit = () => {
    introTa.style.setProperty("height", "auto");
    introTa.style.setProperty("height", `${introTa.scrollHeight}px`);
  };
  introTa.addEventListener("input", fit);
  introTa.addEventListener("blur", async () => {
    const v = introTa.value.trim();
    if (v === savedIntro) return;
    try {
      const next = await patch(`/api/strips/${encodeURIComponent(slug)}`, { intro: v });
      savedIntro = next.intro;
    } catch (e) {
      say(e.message, { assertive: true });
    }
  });
  root.append(h("div", { class: "group-intro-wrap" }, introTa));
  requestAnimationFrame(fit);

  const guide = styleGuide(patchData);
  if (guide) root.append(guide);

  if (!members.length) {
    root.append(h("p", { class: "note empty-line" }, "Empty for now. Things will settle here."));
  } else {
    const list = h("ul", { class: "grid group-grid", role: "list", "aria-label": `${info.title}, all of it`, dataset: { groupFrames: "" } });
    for (const f of members) {
      const li = frameItem(f, { row: slug });
      if (regroup) {
        li.classList.add("with-action");
        li.append(h("button", { type: "button", class: "link take-out", "aria-label": `take ${f.title} out of ${info.title}`, onclick: async () => {
          try {
            await patch(`/api/clips/${encodeURIComponent(f.uid)}`, { strips_remove: [slug] });
            li.remove();
            emit("pinned-changed");
            announce("Taken out.");
          } catch (e) {
            say(e.message, { assertive: true });
          }
        } }, "not in this group"));
      }
      list.append(li);
    }
    root.append(h("h2", { class: "label sec" }, regroup ? "regroup: take out what does not belong" : "all of it"), list);
    if (regroup) root.append(h("p", { class: "meta" }, "To add a frame, open it and use add to a group."));
  }

  const cmd = `taste export --strip ${slug} --html --out ./${slug}-page`;
  root.append(
    h("p", { class: "group-export" }, [
      h("span", { class: "meta" }, "export a page of this group: "),
      h("button", { type: "button", class: "link", dataset: { act: "copy-export" }, onclick: () => copyText(cmd).then(() => say("Copied the command.", { ms: 1600 })) }, "copy the command"),
    ]),
  );
  return root;
}
