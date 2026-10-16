import { get, post, qs } from "../api.js";
import { probe } from "../aspect.js";
import { frameItem } from "../components/frame.js";
import { announce, copyText, h, icon, say } from "../dom.js";
import { clock, dayLabel, hexOf, shortDate, whySentence } from "../fmt.js";
import { remember } from "../store.js";

const harnessName = (s) => String(s ?? "").replace(/-/g, " ");

// Swatches only; the hex values show on hover or focus and are in the text the model received, further down.
function paletteRow(hexes) {
  return h("span", { class: "chips", tabindex: "0", role: "img", "aria-label": `Palette: ${hexes.join(", ")}` }, [
    ...hexes.map((x) => h("i", { class: "chip-sw", style: { background: `#${x}` } })),
    h("span", { class: "hx", "aria-hidden": "true" }, hexes.join("  ")),
  ]);
}

function patchBlock(line) {
  if (!line) return null;
  const parts = line.replace(/^Patch:\s*/, "").split(" | ");
  const rows = [];
  for (const p of parts) {
    const m = /^(palette|mood|type|avoid)\s+(.*)$/.exec(p);
    if (!m) continue;
    if (m[1] === "palette") rows.push(h("b", {}, "palette"), paletteRow(m[2].split(/\s+/).filter(Boolean).map(hexOf)));
    else rows.push(h("b", {}, m[1]), h("span", {}, m[2]));
  }
  if (!rows.length) return null;
  return h("div", { class: "patch", dataset: { patch: "" } }, [h("h2", { class: "label patch-title" }, "style guide"), h("div", { class: "patch-grid" }, rows)]);
}

function entryRow(sheetId, fr, frame, mark, i) {
  const li = h("li", { class: `entry${i === 0 ? " is-first" : ""}`, dataset: { entry: fr.uid ?? fr.rank } });
  const thumb = frame
    ? h("ul", { class: "entry-frame", role: "list", "aria-label": fr.title }, frameItem(frame, { row: "sheet" }))
    : h("div", { class: "entry-gone", role: "img", "aria-label": `${fr.title}, no longer in the library` });
  const hexes = (fr.palette ?? []).map(hexOf);
  const kind = [fr.type, ...(fr.mood ?? [])].filter(Boolean).join(" · ");
  // Shown on hover or keyboard focus of the entry, never on touch; always in the Loupe under "about this frame".
  const copy = fr.path
    ? h("span", { class: "entry-copy" }, [
        kind ? h("span", { "aria-hidden": "true" }, " · ") : null,
        h("button", { type: "button", class: "link", dataset: { act: "copy-entry-path" }, title: fr.path, "aria-label": `copy path, ${fr.title}`, onclick: () => copyText(fr.path).then(() => say("Copied the file path.", { ms: 1600 })) }, "copy path"),
      ])
    : null;
  const text = h("div", { class: "entry-text" }, [
    h("p", { class: "entry-title" }, [h("span", { class: "rank" }, String(fr.rank)), h("b", {}, fr.title)]),
    kind || copy ? h("p", { class: "meta entry-kind" }, [kind, copy]) : null,
    fr.why ? h("p", { class: "why-line" }, whySentence(fr.why)) : null,
    hexes.length ? h("p", { class: "pal-line" }, paletteRow(hexes)) : null,
  ]);
  const actions = h("div", { class: "entry-actions", role: "group", "aria-label": `Mark ${fr.title}` });
  if (fr.uid && fr.available) {
    for (const [verdict, label, ic] of [["used", "used", "used"], ["not_this", "not this", "not"]]) {
      const btn = h("button", {
        type: "button",
        class: "quiet toggle",
        dataset: { feedback: verdict },
        "aria-pressed": String(mark.get(fr.uid) === verdict),
        onclick: () => setVerdict(sheetId, fr.uid, verdict, actions, mark),
      }, [icon(ic), label]);
      actions.append(btn);
    }
  }
  const side = h("div", { class: "entry-side" }, actions.childElementCount ? actions : null);
  li.append(thumb, text, side);
  return li;
}

async function setVerdict(sheetId, uid, verdict, actions, mark) {
  try {
    await post("/api/feedback", { uid, verdict, sheet_id: sheetId });
    mark.set(uid, verdict);
    for (const b of actions.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.feedback === verdict));
    announce(verdict === "used" ? "Marked used." : "Marked not this.");
  } catch (e) {
    say(e.message, { assertive: true });
  }
}

export async function render({ id }) {
  const root = h("div", { class: "view sheets-view", dataset: { view: "sheets" } });
  root.append(h("h1", { class: "page-title" }, "Sheets"), h("p", { class: "meta page-sub" }, "what each AI was handed"));
  const list = await get(`/api/sheets${qs({ limit: 100 })}`).catch((e) => ({ items: [], error: e }));
  if (!list.items.length) {
    root.append(h("p", { class: "note empty-line" }, "No AI has asked yet. When one starts design work, what I handed it shows up here."));
    return root;
  }
  const current = list.items.find((s) => s.id === id) ?? list.items[0];
  const grid = h("div", { class: "sheets-grid" });
  const nav = h("nav", { "aria-label": "Sheets by date", class: "sheet-nav" });
  let day = null;
  let ul = null;
  const dl = h("div", { class: "sheet-list" });
  for (const s of list.items) {
    const d = dayLabel(s.created_at);
    if (d !== day) {
      day = d;
      dl.append(h("h2", { class: "meta sheet-day" }, d));
      ul = h("ul", { role: "list" });
      dl.append(ul);
    }
    ul.append(
      h("li", {}, h("a", { href: `#/sheets/${encodeURIComponent(s.id)}`, class: "pick", "aria-current": s.id === current.id ? "page" : null, dataset: { sheetLink: s.id } }, [
        h("span", { class: "sheet-who" }, `${harnessName(s.harness)} ${clock(s.created_at)}`),
        h("span", { class: "sheet-task" }, s.task_head || "no task line kept"),
      ])),
    );
  }
  nav.append(dl);

  const article = h("article", { class: "sheet", dataset: { sheet: current.id }, "aria-labelledby": "sh-stamp" });
  grid.append(nav, article);
  root.append(grid);

  const detail = await get(`/api/sheets/${encodeURIComponent(current.id)}`);
  const marks = new Map(detail.frames.filter((f) => f.uid && f.verdict).map((f) => [f.uid, f.verdict]));
  const fulls = await Promise.all(detail.frames.map((f) => (f.uid && f.available ? get(`/api/clips/${encodeURIComponent(f.uid)}`).catch(() => null) : null)));
  fulls.filter(Boolean).forEach(remember);
  await probe(fulls.filter(Boolean), 250);

  article.append(
    h("p", { class: "stamp", id: "sh-stamp", dataset: { stamp: "" } }, detail.stamp),
    detail.task_head ? h("p", { class: "sheet-task-line", dataset: { task: "" } }, detail.task_head) : h("p", { class: "meta sheet-task-line" }, "the task line was not kept"),
    h("p", { class: "meta sheet-meta" }, `${harnessName(detail.harness)} · ${shortDate(detail.created_at)} ${clock(detail.created_at)}`),
  );
  const entries = h("ol", { class: "entries" }, detail.frames.map((fr, i) => entryRow(current.id, fr, fulls[i], marks, i)));
  article.append(entries);
  const patch = patchBlock(detail.patch);
  const received = h("details", { class: "received", dataset: { received: "" } }, [
    h("summary", {}, [icon("next", "ic-s"), "what the model received"]),
    h("div", { class: "received-body" }, [
      h("p", { class: "sheet-tools" }, [
        h("button", { type: "button", class: "link", dataset: { act: "copy-text" }, onclick: () => copyText(detail.text).then(() => say("Copied the sheet.", { ms: 1600 })) }, "copy as text"),
        " · ",
        h("button", { type: "button", class: "link", onclick: () => copyText(detail.path).then(() => say("Copied the file path.", { ms: 1600 })) }, "copy the file path"),
      ]),
      patch,
      h("p", { class: "label received-label" }, "exact text, as the model got it"),
      h("pre", { class: "terminal", tabindex: "0", "aria-label": "Sheet text as the model received it" }, detail.text),
    ]),
  ]);
  article.append(received);

  root.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const entry = e.target.closest?.(".entry");
    const verdict = { u: "used", n: "not_this" }[e.key.toLowerCase()];
    if (!entry || !verdict || e.target.closest("input, textarea")) return;
    const btn = entry.querySelector(`[data-feedback="${verdict}"]`);
    if (btn) {
      e.preventDefault();
      btn.click();
    }
  });
  return root;
}
