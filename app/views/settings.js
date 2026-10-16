import { post } from "../api.js";
import { doctor } from "./doctor-cache.js";
import { backControl } from "../components/back.js";
import { announce, clear, copyText, h, icon, say } from "../dom.js";
import { showPath } from "../fmt.js";
import { hashFor } from "../router.js";

const SECTIONS = [
  ["library", "Library"],
  ["privacy", "Privacy"],
  ["capture", "Capture"],
  ["ai-tools", "AI tools"],
  ["sweep", "Sweep"],
  ["about", "About"],
];

const block = (...kids) => h("div", { class: "setting" }, kids);
const cmd = (text) => h("button", { type: "button", class: "cmd", onclick: () => copyText(text).then(() => say("Copied.", { ms: 1400 })), "aria-label": `copy: ${text}` }, text);

function library(doc) {
  const lib = doc.paths.library;
  return [
    block(h("p", { class: "voice-s" }, "Everything I keep lives in one folder I own."), h("p", { class: "path-line", dataset: { path: "" } }, showPath(lib)), h("p", { class: "meta" }, "Files are the source of truth. The index and everything else can be rebuilt from them.")),
    block(
      h("p", { class: "setting-title" }, "Index"),
      h("p", { class: "meta" }, `${showPath(lib)}/INDEX.md is what an AI tool can read without Lightwell running.`),
      h("p", {}, h("button", { type: "button", class: "quiet", dataset: { act: "reindex" }, onclick: async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        try {
          await post("/api/reindex", {});
          say("The index is rebuilt from the files.");
        } catch (err) {
          say(err.message, { assertive: true });
        }
        b.disabled = false;
      } }, [icon("sheet"), "rebuild the index"])),
    ),
    block(h("p", { class: "setting-title" }, "Take it with me"), h("p", { class: "meta" }, "A zip of the files and a manifest of what is inside."), h("p", {}, cmd("taste export --out ~/Desktop/lightwell.zip"))),
    block(h("p", { class: "setting-title" }, "Bring things in"), h("p", { class: "meta" }, "A folder I already keep. The originals stay where they are."), h("p", {}, cmd("taste import <folder> --from folder"))),
  ];
}

function privacy() {
  return [
    block(h("p", { class: "voice-s" }, [h("span", { class: "local" }, [icon("local", "ic-s"), "on this Mac"]), "Everything is processed on this Mac. Nothing I keep leaves it unless I send it out myself."])),
    block(h("p", { class: "setting-title" }, "Cloud model · off"), h("p", { class: "meta" }, "Only for groups or clips I choose. It sends the thumbnail and its text, never the file, and a sent out mark shows while it is away. This version has no cloud step, so nothing is sent.")),
    block(h("p", { class: "setting-title" }, "Full media"), h("p", { class: "meta" }, "I keep the link, a thumbnail, captions and my notes. Full files only when I ask, one at a time, with the source's terms.")),
    block(h("p", { class: "setting-title" }, "What AI tools receive"), h("p", { class: "meta" }, ["A sheet of a few references (titles, hex, mood, why, paths) goes to the tool's model when it starts design work. The tool can open the files those paths point to. ", h("a", { href: "#/sheets" }, "see Sheets")])),
  ];
}

function capture(doc) {
  return [
    block(h("p", { class: "voice-s" }, "Anything I keep lands on fresh, and develops here on this Mac."), h("p", { class: "meta" }, "The hotkey and the Chrome button are installed separately.")),
    block(h("p", { class: "setting-title" }, "From a terminal"), h("p", {}, cmd("taste add <link or file>"))),
    block(h("p", { class: "setting-title" }, "From a folder"), h("p", { class: "meta" }, `Anything dropped in ${showPath(doc.paths.library)}/inbox is kept.`)),
    block(h("p", { class: "setting-title" }, "From this window"), h("p", { class: "meta" }, "Drop a file or a link anywhere on the table.")),
  ];
}

function aiTools() {
  return [
    block(h("p", { class: "voice-s" }, "When I start design work in these, they get a short sheet of my references. The first line is always the stamp.")),
    ...[
      ["Claude Code", "taste install claude"],
      ["Codex", "taste install codex"],
      ["Gemini CLI", "taste install gemini"],
      ["Cursor", "taste install cursor"],
    ].map(([name, c]) => block(h("p", { class: "setting-title" }, name), h("p", { class: "meta" }, "Shows the exact files before anything is written. Taking it back is one command."), h("p", {}, cmd(c)))),
    block(h("p", { class: "meta" }, ["What each one was handed is in ", h("a", { href: "#/sheets" }, "Sheets"), "."])),
  ];
}

function sweep(doc) {
  return [
    block(h("p", { class: "voice-s" }, "Once a week I get ten frames or fewer from the drawer. Anything I don't touch stays."), h("p", { class: "meta" }, "The day and how long let-go files wait (7, 30 or 90 days) live in the config file.")),
    block(h("p", { class: "setting-title" }, "Config file"), h("p", { class: "path-line" }, showPath(doc.config?.path ?? "")), h("p", { class: "meta" }, "sweep_weekday is 0 for Sunday. letgo_days is 7, 30 or 90.")),
  ];
}

function line(label, status, text) {
  return h("li", { class: `check ${status}` }, [h("span", { class: "check-label" }, label), h("span", { class: "check-status" }, status), h("span", { class: "check-text" }, text)]);
}

function checks(doc) {
  const out = [];
  out.push(line("library", doc.library?.exists && !doc.library.invalid?.length ? "ok" : "look", doc.library?.exists ? `${showPath(doc.paths.library)} is writable; files are the source of truth` : "the library folder is missing"));
  if (doc.library?.invalid?.length) out.push(line("frames", "look", `${doc.library.invalid.length === 1 ? "one file has" : "some files have"} fields I can't read; taste doctor names them`));
  out.push(line("daemon", doc.daemon?.running ? "ok" : "look", doc.daemon?.running ? "running; this window is talking to it" : "not running"));
  out.push(line("index", doc.index_md === "ok" && doc.cache?.consistent !== false ? "ok" : "look", doc.index_md === "ok" ? "in step with the files" : `INDEX.md is ${doc.index_md}`));
  const vision = doc.tools?.["lightwell-vision"];
  out.push(line("helper", vision?.status === "ok" ? "ok" : "look", vision?.status === "ok" ? "Vision, Speech and NaturalLanguage are available on this Mac" : "the enrichment helper is not installed, so frames develop with less"));
  const tools = Object.entries(doc.tools ?? {}).filter(([k, v]) => k !== "lightwell-vision" && v.status !== "ok").map(([k]) => k);
  if (tools.length) out.push(line("tools", "look", `${tools.join(", ")} not found; frames still develop with what exists`));
  out.push(line("search", doc.fts5 ? "ok" : "look", doc.fts5 ? "full text search is available" : "full text search is unavailable"));
  out.push(line("privacy", "ok", "processed on this Mac; no cloud model"));
  for (const w of doc.warnings ?? []) out.push(line("note", "look", w));
  return h("ul", { class: "checks", role: "list", dataset: { doctor: "" } }, out);
}

function appearance() {
  const theme = document.documentElement.getAttribute("data-theme");
  const motion = document.documentElement.getAttribute("data-motion");
  const setTheme = (v) => {
    if (v) document.documentElement.setAttribute("data-theme", v);
    else document.documentElement.removeAttribute("data-theme");
    try {
      if (v) localStorage.setItem("lw-theme", v);
      else localStorage.removeItem("lw-theme");
    } catch {
      /* storage off */
    }
  };
  const setMotion = (reduce) => {
    if (reduce) document.documentElement.setAttribute("data-motion", "reduce");
    else document.documentElement.removeAttribute("data-motion");
    try {
      if (reduce) localStorage.setItem("lw-motion", "reduce");
      else localStorage.removeItem("lw-motion");
    } catch {
      /* storage off */
    }
  };
  const seg = (name, options, current, onpick) =>
    h("div", { class: "seg", role: "radiogroup", "aria-label": name }, options.map(([value, label]) =>
      h("label", { class: "seg-opt" }, [h("input", { type: "radio", name: `seg-${name}`, value: value ?? "", checked: (current ?? null) === value ? true : null, onchange: () => onpick(value) }), h("span", {}, label)]),
    ));
  return block(
    h("p", { class: "setting-title" }, "Appearance"),
    h("p", { class: "meta" }, "It follows this Mac. Noon is the light table, darkroom has the lamps off."),
    seg("Theme", [[null, "follow the system"], ["light", "noon"], ["dark", "darkroom"]], theme, setTheme),
    h("p", { class: "meta seg-gap" }, "Motion"),
    seg("Motion", [[null, "follow the system"], ["reduce", "reduce"]], motion, (v) => setMotion(v === "reduce")),
  );
}

function about(doc) {
  const wrap = [];
  wrap.push(block(h("p", { class: "setting-title" }, "Lightwell"), h("p", { class: "meta" }, `version ${doc.daemon?.version ?? ""}`)));
  wrap.push(appearance());
  const out = h("div", { class: "setting" });
  const runBtn = h("button", { type: "button", class: "quiet", dataset: { act: "run-checks" } }, [icon("sweep"), "run checks"]);
  const host = h("div", { class: "checks-host" }, checks(doc));
  runBtn.addEventListener("click", async () => {
    runBtn.disabled = true;
    try {
      const fresh = await doctor(true);
      clear(host);
      host.append(checks(fresh));
      announce("Checks are done.");
    } catch (e) {
      say(e.message, { assertive: true });
    }
    runBtn.disabled = false;
  });
  out.append(h("p", { class: "setting-title" }, "Checks"), h("p", { class: "meta" }, "The same as taste doctor. If something stops working, start here."), h("p", {}, runBtn), host);
  wrap.push(out);
  wrap.push(block(h("p", {}, h("a", { href: "#/setup", dataset: { act: "setup-again" } }, "run setup again"))));
  return wrap;
}

export async function render({ id }) {
  const section = SECTIONS.some(([k]) => k === id) ? id : "library";
  const root = h("div", { class: "view settings-view", dataset: { view: "settings", section } });
  root.append(h("div", { class: "sweep-bar" }, backControl("back to the table", "#/table")), h("h1", { class: "page-title" }, "Settings"));
  const nav = h("nav", { class: "settings-nav", "aria-label": "Settings sections" }, h("ul", { role: "list" }, SECTIONS.map(([k, label]) =>
    h("li", {}, h("a", { href: hashFor.settings(k), class: "pick", "aria-current": k === section ? "page" : null, dataset: { section: k } }, label)),
  )));
  const body = h("section", { class: "settings-body", "aria-label": SECTIONS.find(([k]) => k === section)[1] });
  const make = { library, privacy, capture, "ai-tools": aiTools, sweep, about }[section];
  root.append(h("div", { class: "settings-grid" }, nav, body));
  doctor().then((doc) => body.append(...make(doc)));
  return root;
}
