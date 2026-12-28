import { get, pages, patch } from "../api.js";
import { probe } from "../aspect.js";
import { backControl } from "../components/back.js";
import { fixerEditor } from "../components/fixer.js";
import { claudeOn, sentMark, wouldGo } from "../components/cloud.js";
import { frameItem } from "../components/frame.js";
import { hexRow } from "../components/palette.js";
import { choice } from "../components/choice.js";
import { announce, clear, copyText, h, icon, iconButton, say } from "../dom.js";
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

// What the style guide holds beyond the look: said in details, because the look is already on the page.
function guideFacts(d) {
  return [["type", d?.type], ["avoid", d?.avoid]].filter(([, v]) => v).flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]);
}

export async function render({ id: slug, params }) {
  const root = h("div", { class: "view group-view", dataset: { view: "group", strip: slug } });
  let info;
  try {
    info = await get(`/api/strips/${encodeURIComponent(slug)}`);
  } catch (e) {
    root.append(h("div", { class: "group-bar" }, backControl("table", "#/table", "Back to the table")), h("h1", { class: "page-title" }, "Group"), h("p", { class: "note" }, e.status === 404 ? "I don't have a group called that." : e.message));
    return root;
  }
  root.dataset.title = info.title;
  const members = await pages("/api/clips", { strip: slug }, 1000);
  members.sort((a, b) => (a.captured_at < b.captured_at ? -1 : a.captured_at > b.captured_at ? 1 : 0));
  members.forEach(remember);
  await probe(members.slice(0, 80), 700);
  const strips = (await get("/api/strips").catch(() => ({ items: [info] }))).items;
  const patchData = await get(`/api/patch?strip=${encodeURIComponent(slug)}`).catch(() => null);
  const guide = patchData?.patch ?? null;

  const title = h("h1", { class: "page-title group-title", tabindex: "-1" });
  const pinBtn = iconButton("pin", "", null, { dataset: { act: "pin" } });
  // The next chevron turned: up and down on the table.
  const up = iconButton("next", `Move ${info.title} up on the table`, null, { dataset: { act: "move-up", tip: "Move up" } });
  const down = iconButton("next", `Move ${info.title} down on the table`, null, { dataset: { act: "move-down", tip: "Move down" } });
  const paintPin = () => {
    pinBtn.setAttribute("aria-pressed", String(Boolean(info.pinned)));
    pinBtn.setAttribute("aria-label", info.pinned ? "Unpin" : "Pin to the table");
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

  // The name and the reason are edited where they stand: a click opens the field in place.
  const nameBtn = h("button", { type: "button", class: "click-edit", "aria-description": "Click to rename", dataset: { act: "rename" }, onclick: () => {
    title.hidden = true;
    nameInput.hidden = false;
    nameInput.focus();
    nameInput.select();
  } }, info.title);
  title.append(nameBtn);
  const nameInput = h("input", { class: "rename rename-title", type: "text", value: info.title, "aria-label": "Group name", maxlength: "80", hidden: true });
  const closeName = (back) => {
    if (nameInput.hidden) return;
    nameInput.value = info.title;
    title.hidden = false;
    if (back) nameBtn.focus();
    nameInput.hidden = true;
  };
  const saveName = async (back) => {
    const t = nameInput.value.trim();
    if (t && t !== info.title) {
      try {
        info = await patch(`/api/strips/${encodeURIComponent(slug)}`, { title: t });
        nameBtn.textContent = info.title;
        dropStripCache();
        emit("pinned-changed");
        announce("Saved.");
      } catch (e) {
        say(e.message, { assertive: true });
        return;
      }
    }
    // Saving takes a moment: focus comes back only when it has not gone somewhere else meanwhile.
    closeName(back && document.activeElement === nameInput);
  };
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveName(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeName(true);
    }
  });
  nameInput.addEventListener("blur", () => nameInput.hidden || saveName(false));
  const edit = iconButton("pencil", "Take images out", () => setTaking(!root.classList.contains("taking-out")), { "aria-pressed": "false", dataset: { act: "take-out" } });
  const setTaking = (on) => {
    root.classList.toggle("taking-out", on);
    edit.setAttribute("aria-pressed", String(on));
    edit.setAttribute("aria-label", on ? "Done" : "Take images out");
    edit.replaceChildren(icon(on ? "used" : "pencil"));
  };

  // DR-13: a group that always sends says so in its head, not only in its details.
  const mark = h("div", { class: "sent-slot" });
  let claude = false;
  const paintMark = () => {
    clear(mark);
    if (claude && info.cloud === "on") mark.append(sentMark("goes to Claude"));
  };
  claudeOn().then((v) => {
    claude = v;
    paintMark();
    paintCount();
    off.hidden = v;
  });
  const off = h("a", { href: "#/settings/privacy", class: "meta", hidden: true }, "Claude is off in Settings");
  const send = choice("Send to Claude", [["", "when I choose"], ["on", "always"], ["off", "never"]], info.cloud ?? "", async (v) => {
    info = await patch(`/api/strips/${encodeURIComponent(slug)}`, { cloud: v || null });
    dropStripCache();
    paintMark();
    paintCount();
  });
  // What "always" does is said before it is chosen, because what has left cannot come back.
  const count = h("p", { class: "meta send-count", dataset: { sendCount: "" }, hidden: true });
  const paintCount = () => {
    count.hidden = !claude || info.cloud === "off";
    if (info.cloud === "on") {
      count.textContent = "New ones go as they come. One you stopped stays here.";
      return;
    }
    const n = wouldGo(members, strips, slug);
    count.textContent = n ? `Always sends ${n} ${n === 1 ? "picture" : "pictures"} now, and new ones as they come.` : "Always sends new ones as they come.";
  };

  root.append(
    h("div", { class: "group-bar" }, [backControl("table", "#/table", "Back to the table"), h("div", { class: "group-actions" }, [up, down, pinBtn])]),
    h("div", { class: "group-head" }, [title, nameInput, members.length ? edit : null]),
  );

  // Why here, then the line about it. One plus stands for whichever is missing and opens that field.
  const about = h("div", { class: "group-about" });
  const introTa = h("textarea", { class: "note-input group-intro", rows: "1", placeholder: "add a line", "aria-label": "About this group", dataset: { note: "" } });
  introTa.value = info.intro ?? "";
  let savedIntro = info.intro ?? "";
  const fit = () => {
    introTa.style.setProperty("height", "auto");
    introTa.style.setProperty("height", `${introTa.scrollHeight}px`);
  };
  introTa.addEventListener("input", fit);
  introTa.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    introTa.value = savedIntro;
    paintAbout({ back: ["about", "why"] });
  });
  introTa.addEventListener("blur", async () => {
    const v = introTa.value.trim();
    if (v !== savedIntro) {
      try {
        const next = await patch(`/api/strips/${encodeURIComponent(slug)}`, { intro: v });
        savedIntro = next.intro ?? "";
      } catch (e) {
        say(e.message, { assertive: true });
        return;
      }
    }
    if (!about.contains(document.activeElement)) paintAbout();
  });
  function paintAbout({ why = false, intro = false, back } = {}) {
    const fixer = info.fixer ?? "";
    const line = why
      ? fixerEditor(info, { onSaved: dropStripCache, onClose: (byKey) => {
          if (byKey && about.contains(document.activeElement)) paintAbout({ back: ["why", "about"] });
          else if (!about.contains(document.activeElement)) paintAbout();
        } })
      : fixer
        ? h("button", { type: "button", class: "group-why click-edit", "aria-description": "Click to change", dataset: { why: "", act: "why" }, onclick: () => paintAbout({ why: true }) }, fixer)
        : null;
    const label = fixer ? "Add a line about this group" : "Say why this group is here";
    const plus = why || intro || (fixer && savedIntro) ? null : h("button", { type: "button", class: "x plus", "aria-label": label, dataset: { act: "about", tip: label }, onclick: () => paintAbout({ why: !fixer, intro: !savedIntro }) }, icon("plus"));
    about.replaceChildren(...[line || plus ? h("div", { class: "group-reason" }, [line, plus]) : null, savedIntro || intro ? h("div", { class: "group-intro-wrap" }, introTa) : null].filter(Boolean));
    requestAnimationFrame(fit);
    if (why) about.querySelector("[data-fixer]").focus();
    else if (intro) introTa.focus();
    else if (back) back.map((a) => about.querySelector(`[data-act=${a}]`)).find(Boolean)?.focus();
  }
  paintAbout();
  root.append(about, mark);

  if (guide?.palette?.length || guide?.mood?.length) {
    root.append(h("div", { class: "loupe-look group-look", dataset: { patch: "" } }, [
      hexRow({ palette: guide.palette }),
      guide.mood?.length ? h("div", { class: "words mood", role: "list", "aria-label": "Mood" }, guide.mood.map((m) => h("span", { role: "listitem" }, m))) : null,
    ]));
  }

  if (!members.length) {
    root.append(h("p", { class: "note empty-line" }, "Empty for now."));
  } else {
    const list = h("ul", { class: "wall", role: "list", "aria-label": info.title, dataset: { groupFrames: "" } });
    for (const f of members) {
      const li = frameItem(f, { row: slug });
      li.append(iconButton("not", `Take ${f.title} out of ${info.title}`, async () => {
        try {
          await patch(`/api/clips/${encodeURIComponent(f.uid)}`, { strips_remove: [slug] });
          li.remove();
          emit("pinned-changed");
          announce("Taken out.");
        } catch (e) {
          say(e.message, { assertive: true });
        }
      }, { class: "s on-print take-out", dataset: { tip: "Not in this group" } }));
      list.append(li);
    }
    root.append(list);
  }

  const cmd = `taste export --strip ${slug} --html --out ./${slug}-page`;
  root.append(
    h("details", { class: "about", dataset: { about: "" } }, [
      h("summary", {}, "details"),
      h("dl", { class: "facts" }, [
        ...guideFacts(guide),
        h("dt", {}, "Send to Claude"),
        h("dd", {}, [send, off, count]),
        h("dt", {}, "export"),
        h("dd", {}, iconButton("copy", "Copy the export command", () => copyText(cmd).then(() => say("Copied the command.", { ms: 1600 })), { class: "s", dataset: { act: "copy-export" } })),
      ]),
    ]),
  );
  if (params?.get("regroup") === "1") requestAnimationFrame(() => setTaking(true));
  return root;
}
