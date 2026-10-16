import { get, patch, post } from "../api.js";
import { probe } from "../aspect.js";
import { backControl } from "../components/back.js";
import { frameItem } from "../components/frame.js";
import { announce, clear, h, say } from "../dom.js";
import { letGoLine, shortDate } from "../fmt.js";
import { local, remember } from "../store.js";
import { dropStripCache, strips } from "./loupe.js";

const CHOICES = [
  ["keep", "keep", "K"],
  ["let_go", "let go", "L"],
  ["regroup", "regroup", "R"],
];

async function proposal() {
  const declined = new Set(local.get("declined-groups", []));
  const all = await strips().catch(() => []);
  const cand = all.find((s) => !s.pinned && s.by !== "owner" && !declined.has(s.slug));
  if (!cand) return null;
  const { pages } = await import("../api.js");
  const members = await pages("/api/clips", { strip: cand.slug }, 40);
  if (members.length < 4) return null;
  members.forEach(remember);
  return { strip: cand, members: members.slice(0, 6) };
}

function card(f, choice, setChoice, groups) {
  const name = `sw-${f.uid}`;
  const fs = h("fieldset", { class: "card", dataset: { sweepCard: f.uid } });
  fs.append(h("legend", { class: "vh" }, f.title));
  fs.append(h("ul", { class: "card-frame", role: "list", "aria-label": f.title }, frameItem(f, { row: "sweep" })));
  fs.append(h("p", { class: "meta card-meta" }, [f.title, h("br"), `kept ${shortDate(f.captured_at)}`]));
  const picker = h("div", { class: "regroup-picker", hidden: true, dataset: { regroupPicker: "" } }, [
    h("label", { class: "meta", for: `rg-${f.uid}` }, "which group"),
    h("input", { id: `rg-${f.uid}`, type: "text", class: "group-input", list: `rg-list-${f.uid}`, placeholder: "pick or name one", autocomplete: "off", spellcheck: "false", maxlength: "80" }),
    h("datalist", { id: `rg-list-${f.uid}` }, groups.map((g) => h("option", { value: g.title }))),
  ]);
  const radios = CHOICES.map(([value, label, key]) => {
    const input = h("input", { type: "radio", name, value, checked: value === choice.value ? true : null, onchange: () => {
      choice.value = value;
      picker.hidden = value !== "regroup";
      if (value === "regroup") picker.querySelector("input").focus();
      setChoice(f.uid, value);
    } });
    return h("label", { class: "radio" }, [input, h("span", {}, label), h("span", { class: "key", "aria-hidden": "true" }, key)]);
  });
  fs.append(h("div", { class: "radios" }, radios), picker);
  return fs;
}

async function apply(f, choice, groups) {
  if (choice.value === "keep") {
    await post(`/api/sweep/${encodeURIComponent(f.uid)}`, { decision: "keep" });
    return { f, decision: "keep" };
  }
  if (choice.value === "let_go") {
    await post(`/api/sweep/${encodeURIComponent(f.uid)}`, { decision: "let_go" });
    return { f, decision: "let_go" };
  }
  const input = document.getElementById(`rg-${f.uid}`);
  const typed = input?.value.trim();
  const known = groups.find((g) => g.title.toLowerCase() === typed?.toLowerCase());
  await post(`/api/sweep/${encodeURIComponent(f.uid)}`, { decision: "regroup", strip: known ? known.slug : typed });
  return { f, decision: "regroup", strip: known ? known.slug : typed };
}

export async function render() {
  const root = h("div", { class: "view sweep-view", dataset: { view: "sweep" } });
  const bar = h("div", { class: "sweep-bar" }, backControl("back to deep", "#/deep"));
  root.append(bar, h("h1", { class: "page-title" }, "this week's sweep"));
  const res = await get("/api/sweep").catch(() => ({ items: [] }));
  const items = res.items.slice(0, 10);
  if (!items.length) {
    root.append(h("p", { class: "note empty-line" }, "Nothing to sweep this week."));
    return root;
  }
  items.forEach(remember);
  await probe(items, 250);
  const groups = await strips().catch(() => []);
  const choices = new Map(items.map((f) => [f.uid, { value: "keep" }]));
  const done = h("button", { type: "button", class: "quiet", dataset: { act: "sweep-done" }, "aria-keyshortcuts": "Meta+Enter Control+Enter" }, "done");
  bar.append(done);
  root.append(h("p", { class: "note" }, "Ten or fewer, then I'm done. Anything I don't touch stays."));
  const grid = h("div", { class: "sweep-grid" }, items.map((f) => card(f, choices.get(f.uid), () => {}, groups)));
  root.append(grid);

  const prop = await proposal().catch(() => null);
  let propBox = null;
  if (prop) {
    const name = h("input", { id: "prop-name", type: "text", class: "group-input", value: prop.strip.title, "aria-label": "Group name", maxlength: "80" });
    const status = h("span", { class: "meta" });
    const decide = async (v) => {
      try {
        if (v === "pin") {
          const pinned = groups.filter((g) => g.pinned).length;
          if (pinned >= 7) {
            status.textContent = "The table holds seven. Unpin one to make room.";
            return;
          }
          await patch(`/api/strips/${encodeURIComponent(prop.strip.slug)}`, { title: name.value.trim() || prop.strip.title, pinned: true });
          status.textContent = "Pinned to the table, at the bottom.";
        } else if (v === "leave") {
          status.textContent = "Left in Deep.";
        } else {
          local.set("declined-groups", [...local.get("declined-groups", []), prop.strip.slug]);
          status.textContent = "I won't group these again.";
        }
        dropStripCache();
        propBox.querySelectorAll("button").forEach((b) => (b.hidden = true));
        announce(status.textContent);
      } catch (e) {
        say(e.message, { assertive: true });
      }
    };
    propBox = h("section", { class: "proposal", "aria-labelledby": "ph" }, [
      h("h2", { class: "label", id: "ph" }, `These sit together: “${prop.strip.fixer ?? prop.strip.title}”`),
      h("ul", { class: "row", role: "list", "aria-label": "proposed group" }, prop.members.map((f) => frameItem(f, { row: "prop" }))),
      h("p", { class: "proposal-name" }, [h("label", { class: "meta", for: "prop-name" }, "name "), name]),
      h("p", { class: "proposal-actions" }, [
        h("button", { type: "button", class: "quiet", onclick: () => decide("pin") }, "pin to the table"),
        h("button", { type: "button", class: "quiet", onclick: () => decide("leave") }, "leave in Deep"),
        h("button", { type: "button", class: "quiet", onclick: () => decide("no") }, "don't group these"),
        status,
      ]),
    ]);
    root.append(propBox);
  }

  async function finish() {
    for (const f of items) {
      const c = choices.get(f.uid);
      if (c.value === "regroup" && !document.getElementById(`rg-${f.uid}`)?.value.trim()) {
        document.getElementById(`rg-${f.uid}`)?.focus();
        say("Pick a group for the ones to regroup, or choose keep.");
        return;
      }
    }
    done.disabled = true;
    const results = [];
    for (const f of items) {
      try {
        results.push(await apply(f, choices.get(f.uid), groups));
      } catch (e) {
        say(e.message, { assertive: true });
      }
    }
    local.set("sweep-done", Date.now());
    dropStripCache();
    showEdit(root, results);
  }
  done.addEventListener("click", finish);
  root.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      done.click();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest("input[type=text], textarea")) return;
    const map = { k: "keep", l: "let_go", r: "regroup" }[e.key.toLowerCase()];
    const cardEl = e.target.closest?.("[data-sweep-card]");
    if (cardEl && map) {
      const input = cardEl.querySelector(`input[value="${map}"]`);
      if (input) {
        e.preventDefault();
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        input.focus();
      }
    }
  });
  return root;
}

function showEdit(root, results) {
  const kept = results.filter((r) => r.decision !== "let_go").map((r) => r.f);
  const gone = results.filter((r) => r.decision === "let_go");
  const regrouped = results.filter((r) => r.decision === "regroup");
  clear(root);
  root.append(
    h("div", { class: "sweep-bar" }, backControl("back to deep", "#/deep")),
    h("h1", { class: "page-title", tabindex: "-1" }, "this week's edit"),
  );
  root.append(h("ul", { class: "grid edit-grid", role: "list", "aria-label": "this week's edit", dataset: { edit: "" } }, kept.map((f) => frameItem(f, { row: "edit" }))));
  const undo = h("button", { type: "button", class: "quiet", dataset: { act: "undo-sweep" }, onclick: async () => {
    undo.disabled = true;
    for (const r of gone) await post(`/api/clips/${encodeURIComponent(r.f.uid)}/restore`).catch(() => {});
    for (const r of regrouped) await patch(`/api/clips/${encodeURIComponent(r.f.uid)}`, { strips_remove: [r.strip] }).catch(() => {});
    local.set("sweep-done", 0);
    dropStripCache();
    announce("The sweep is undone.");
    undo.replaceWith(h("span", { class: "meta" }, "undone"));
  } }, "undo the sweep");
  root.append(h("p", { class: "sweep-tools" }, undo));
  root.append(h("p", { class: "note" }, gone.length ? "Let go of the rest. They wait in the let-go folder for 30 days." : "Kept them all."));
  root.append(h("p", { class: "meta" }, "That is the sweep. Same time next week."));
  if (gone.length) {
    const f0 = gone[0].f;
    say(letGoLine(f0), {
      action: "undo",
      ms: 10_000,
      onaction: () => undo.click(),
    });
  }
  root.querySelector("h1")?.focus();
  announce("Swept.");
}

