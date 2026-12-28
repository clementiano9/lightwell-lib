import { patch as apiPatch, post } from "../api.js";
import { choice } from "../components/choice.js";
import { clipsOn, setClips } from "../components/clips.js";
import { announce, clear, copyText, h, icon, iconButton, say } from "../dom.js";
import { shortDate, showPath } from "../fmt.js";
import { emit } from "../store.js";
import { doctor } from "./doctor-cache.js";

// One page, like the last page of a book: a name, its value, and the action beside it. A line of explanation only for what leaves
// this Mac and for what moves a file. The old addresses #/settings/<section> go to their part of the page.
const SECTIONS = [["library", "library"], ["privacy", "privacy"], ["capture", "capture"], ["ai-tools", "AI tools"], ["about", "about"]];
const PLACE = { sweep: "library" };

const row = (name, value, { after = null, ...props } = {}) => h("div", { class: "setting", ...props }, [h("span", { class: "setting-title" }, name), h("div", { class: "setting-value" }, value), after ? h("p", { class: "meta setting-after" }, after) : null]);
const copy = (label, text) => iconButton("copy", label, () => copyText(text).then(() => say("Copied.", { ms: 1400 })), { class: "s", dataset: { copies: text } });
const path = (p, label = "Copy the path") => [h("span", { class: "path-line", dataset: { path: "" } }, showPath(p)), copy(label, p)];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function library(doc) {
  const index = h("span", {}, doc.index_md === "ok" ? "up to date" : "out of step");
  const again = iconButton("again", "Rebuild the index", async () => {
    again.disabled = true;
    try {
      await post("/api/reindex", {});
      index.textContent = "up to date";
      say("The index is rebuilt from the files.");
    } catch (e) {
      say(e.message, { assertive: true });
    }
    again.disabled = false;
  }, { class: "s", dataset: { act: "reindex" } });
  const c = doc.config ?? {};
  const keep = async (fields) => {
    Object.assign(c, await apiPatch("/api/config/library", fields));
    doctor(true);
  };
  return [
    row("Folder", path(doc.paths.library)),
    row("Index", [index, again]),
    row("Export", ["taste export", copy("Copy the export command", "taste export --out ~/Desktop/lightwell.zip")]),
    row("Import", ["taste import", copy("Copy the import command", "taste import <folder> --from folder")]),
    row("Sweep", choice("Sweep", DAYS.map((d, i) => [i, d]), c.sweep_weekday ?? 0, (v) => keep({ sweep_weekday: v }))),
    row("Let go", choice("Let go", [[7, "gone after 7 days"], [30, "30 days"], [90, "90 days"]], c.letgo_days ?? 30, (v) => keep({ letgo_days: v })), { after: "Older ones are deleted for good each night." }),
    c.path ? row("Config", path(c.path)) : null,
  ];
}

// Exactly what a request carries: see buildUserPrompt and the small copy in src/enrich/stages/cloud.ts.
const SENDS = "A small copy, or one still of a clip, with its title, tags and mood, and the tag words I use.";

function privacy(doc) {
  const initial = doc.config?.cloud ?? {};
  const state = { enabled: !!initial.enabled, auto: !!initial.auto, provider: initial.provider === "api" ? "api" : "cli", has_key: !!initial.has_key };
  const host = h("div", { class: "setting-group" });
  const save = async (fields) => {
    const { cloud } = await apiPatch("/api/config/cloud", fields);
    Object.assign(state, { enabled: !!cloud.enabled, auto: !!cloud.auto, provider: cloud.provider === "api" ? "api" : "cli", has_key: !!cloud.has_key });
    if (doc.config) doc.config.cloud = { ...doc.config.cloud, ...cloud };
    doctor(true);
  };
  const again = (label, value) => {
    render();
    host.querySelector(`[aria-label="${label}"] input[value="${value}"]`)?.focus();
  };
  function render() {
    const when = state.enabled ? (state.auto ? "every" : "choose") : "never";
    clear(host);
    host.append(
      row("Send to Claude", choice("Send to Claude", [["never", "never"], ["choose", "when I choose"], ["every", "every new picture and clip"]], when, async (v) => {
        await save({ enabled: v !== "never", auto: v === "every" });
        again("Send to Claude", v);
      }), { after: SENDS }),
    );
    if (!state.enabled) return;
    host.append(row("Through", choice("Through", [["cli", "Claude Code"], ["api", "API key"]], state.provider, async (v) => {
      await save({ provider: v });
      again("Through", v);
    })));
    if (state.provider !== "api") return;
    const input = h("input", { type: "password", class: "field key-input", placeholder: state.has_key ? "saved in the Keychain" : "sk-ant-...", "aria-label": "Anthropic API key", autocomplete: "off", spellcheck: "false" });
    const keep = async (api_key, done) => {
      try {
        await save({ api_key });
        render();
        say(done);
      } catch (e) {
        say(e.message, { assertive: true });
      }
    };
    host.append(row("Key", [
      input,
      h("button", { type: "button", class: "word", onclick: () => input.value.trim() && keep(input.value.trim(), "Key saved to the Keychain.") }, "save"),
      state.has_key ? h("button", { type: "button", class: "word", onclick: () => keep("", "Key removed.") }, "remove") : null,
    ]));
  }
  render();
  const { total = 0, last_at: at = null } = doc.sent ?? {};
  return [host, row("AI tools", "read the references they ask for, pictures included"), row("Sent to Claude", total ? h("span", { class: "sent", dataset: { sent: total } }, [icon("sent"), `${total} ${total === 1 ? "time" : "times"}${at ? `, last on ${shortDate(at)}` : ""}`]) : h("span", { dataset: { sent: 0 } }, "nothing yet"))];
}

const KEYS = { ctrl: "⌃", alt: "⌥", opt: "⌥", option: "⌥", shift: "⇧", cmd: "⌘" };
const chord = (s) => (s ? s.split("+").map((k) => KEYS[k] ?? k.toUpperCase()).join("") : null);

function capture(doc) {
  const originals = h("div", { class: "setting-group", dataset: { setting: "trash-original" } });
  const render = (on, focus) => {
    clear(originals);
    originals.append(row("Originals", choice("Originals", [["stay", "stay"], ["trash", "go to the Trash"]], on ? "trash" : "stay", async (v) => {
      const { capture: saved } = await apiPatch("/api/config/capture", { trash_original: v === "trash" });
      if (doc.config) doc.config.capture = saved;
      render(saved.trash_original, true);
    }), { after: on ? "Files added from Finder or the menu bar go to the Trash once copied." : "If you choose the Trash, files added from Finder or the menu bar go there once copied." }));
    if (focus) originals.querySelector("input:checked").focus();
  };
  render(!!doc.config?.capture?.trash_original);
  return [row("Keep a region", chord(doc.config?.hotkey) ?? "off"), row("Inbox", path(`${doc.paths.library}/inbox`)), originals];
}

const TOOLS = [["claude", "Claude Code"], ["codex", "Codex"], ["gemini", "Gemini CLI"], ["cursor", "Cursor"]];
// What each tool receives without asking: src/hooks/claude.ts and src/hooks/cursor.ts.
const GETS = { codex: "gets one sheet per session, on design work", gemini: "gets one sheet per session, on design work", cursor: "gets the references kept for the open project" };
// A tool that is not on this Mac is not a choice to make here.
function aiTools(doc) {
  const by = new Map((doc.integrations ?? []).map((i) => [i.harness, i]));
  return TOOLS.map(([k, name]) => {
    const i = by.get(k) ?? { status: "not found" };
    const there = i.status.startsWith("installed");
    if (k !== "claude" && !there && i.status !== "partial" && i.cli_found === false) return null;
    const value = there ? (k !== "claude" ? GETS[k] : i.every_prompt ? "gets references on every design prompt" : "asks when it needs references") : i.status === "partial" ? "partly connected" : "not connected";
    return row(name, [h("span", {}, value), there ? null : copy("Copy the install command", `taste install ${k}`)], { dataset: { tool: k } });
  });
}

function problems(doc, notes) {
  const out = [];
  const add = (label, text) => out.push([label, text]);
  if (!doc.library?.exists) add("library", "the folder is missing");
  if (doc.library?.invalid?.length) add("frames", `${doc.library.invalid.length === 1 ? "one file has" : "some files have"} fields I can't read; taste doctor names them`);
  if (!doc.daemon?.running) add("daemon", "not running");
  if (doc.index_md !== "ok") add("index", `INDEX.md is ${doc.index_md}`);
  if (doc.tools?.["lightwell-vision"]?.status !== "ok") add("helper", "not installed, so frames develop with less");
  const missing = Object.entries(doc.tools ?? {}).filter(([k, v]) => k !== "lightwell-vision" && v.status !== "ok").map(([k]) => k);
  if (missing.length) add("tools", `${missing.join(", ")} not found`);
  if (!doc.fts5) add("search", "full text search is unavailable");
  // A warning names its subject first ("speech: the model is missing"); that subject is the label.
  if (notes) {
    for (const w of doc.warnings ?? []) {
      const m = /^([a-z][a-z ]{2,14}): (.+)$/i.exec(w);
      add(m ? m[1] : "note", m ? m[2] : w);
    }
  }
  return out;
}

// Working as normal is two words. A problem is always in full (DR-09).
export function checks(doc, { notes = true } = {}) {
  const list = problems(doc, notes);
  return h("div", { class: "checks", dataset: { doctor: list.length ? "look" : "ok" } }, list.length
    ? h("ul", { role: "list" }, list.map(([label, text]) => h("li", { class: "check look" }, [h("span", { class: "check-label" }, label), h("span", { class: "check-text" }, text)])))
    : "all good");
}

const stored = (key, value) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* storage off */
  }
};

function about(doc) {
  const root = document.documentElement;
  const host = h("div", { class: "checks-host" }, checks(doc));
  const run = iconButton("again", "Run the checks", async () => {
    run.disabled = true;
    host.replaceChildren(checks(await doctor(true)));
    announce("Checks are done.");
    run.disabled = false;
    run.focus();
  }, { class: "s", dataset: { act: "run-checks" } });
  const clips = h("div", { class: "setting-value" });
  const paintClips = () => clips.replaceChildren(choice("Clips", [["play", "play"], ["still", "still"]], clipsOn() ? "play" : "still", (v) => setClips(v === "play")));
  paintClips();
  return [
    row("Theme", choice("Theme", [["", "auto"], ["light", "light"], ["dark", "dark"]], root.dataset.theme ?? "", (v) => {
      root.toggleAttribute("data-theme", Boolean(v));
      if (v) root.dataset.theme = v;
      stored("lw-theme", v);
    })),
    row("Motion", choice("Motion", [["", "auto"], ["reduce", "less"]], root.dataset.motion ?? "", (v) => {
      root.toggleAttribute("data-motion", Boolean(v));
      if (v) root.dataset.motion = v;
      stored("lw-motion", v);
      emit("motion");
      paintClips();
    })),
    h("div", { class: "setting" }, [h("span", { class: "setting-title" }, "Clips"), clips]),
    row("Checks", [host, run], { class: "setting is-checks" }),
    row("Setup", h("a", { href: "#/setup", dataset: { act: "setup-again" } }, "run it again")),
    row("Version", doc.daemon?.version ?? ""),
  ];
}

export async function render({ id }) {
  const make = { library, privacy, capture, "ai-tools": aiTools, about };
  const root = h("div", { class: "view settings-view", dataset: { view: "settings" } }, h("h1", { class: "vh", tabindex: "-1" }, "Settings"));
  const doc = await doctor();
  for (const [k, name] of SECTIONS) {
    root.append(h("section", { class: "settings-section", dataset: { section: k }, "aria-labelledby": `set-${k}` }, [h("h2", { class: "ledge-name", id: `set-${k}`, tabindex: "-1" }, name), h("div", { class: "settings-body" }, make[k](doc))]));
  }
  root.goTo = (section) => {
    const sec = root.querySelector(`[data-section="${PLACE[section] ?? section ?? "library"}"]`);
    sec?.scrollIntoView({ block: "start" });
    if (section) sec?.querySelector("h2").focus({ preventScroll: true });
  };
  void id;
  return root;
}
