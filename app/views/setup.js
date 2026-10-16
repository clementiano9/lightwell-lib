import { doctor } from "./doctor-cache.js";
import { backControl } from "../components/back.js";
import { copyText, h, icon, say } from "../dom.js";
import { showPath } from "../fmt.js";
import { hashFor } from "../router.js";

const STEPS = [
  ["folder", "folder"],
  ["first-keep", "first keep"],
  ["ai-tools", "AI tools"],
  ["bring-in", "bring in"],
  ["done", "done"],
];

const cmd = (text) => h("button", { type: "button", class: "cmd", onclick: () => copyText(text).then(() => say("Copied.", { ms: 1400 })), "aria-label": `copy: ${text}` }, text);

const TOOLS = [["claude", "Claude Code"], ["codex", "Codex"], ["gemini", "Gemini CLI"], ["cursor", "Cursor"]];
const TOOL_STATE = { installed: "connected", "installed-unverified": "connected", partial: "partly connected" };

function toolStatus(doc) {
  const by = new Map((doc.integrations ?? []).map((i) => [i.harness, i.status]));
  return h("ul", { class: "ways", role: "list", dataset: { tools: "" } }, TOOLS.map(([k, name]) =>
    h("li", { dataset: { tool: k } }, [h("span", { class: "way-key" }, name), ` ${TOOL_STATE[by.get(k)] ?? "not connected"}`]),
  ));
}

function checkList(doc) {
  const rows = [
    ["library", doc.library?.exists ? "ok" : "look", doc.library?.exists ? "writable; files are the source of truth" : "missing"],
    ["daemon", doc.daemon?.running ? "ok" : "look", doc.daemon?.running ? "running" : "not running"],
    ["helper", doc.tools?.["lightwell-vision"]?.status === "ok" ? "ok" : "look", doc.tools?.["lightwell-vision"]?.status === "ok" ? "Vision, Speech and NaturalLanguage are available" : "not installed; frames develop with less"],
    ["index", doc.index_md === "ok" ? "ok" : "look", doc.index_md === "ok" ? "in step with the files" : String(doc.index_md)],
  ];
  return h("ul", { class: "checks", role: "list", dataset: { doctor: "" } }, rows.map(([label, status, text]) =>
    h("li", { class: `check ${status}` }, [h("span", { class: "check-label" }, label), h("span", { class: "check-status" }, status), h("span", { class: "check-text" }, text)]),
  ));
}

export async function render({ id }) {
  const step = STEPS.some(([k]) => k === id) ? id : "folder";
  const root = h("div", { class: "view setup-view", dataset: { view: "setup", step } });
  const doc = await doctor();
  const idx = STEPS.findIndex(([k]) => k === step);
  const next = STEPS[idx + 1]?.[0];
  const prev = STEPS[idx - 1]?.[0];

  root.append(
    h("nav", { class: "rail", "aria-label": "Setup steps" }, h("ol", { role: "list" }, STEPS.map(([k, label]) =>
      h("li", {}, h("a", { href: hashFor.setup(k), "aria-current": k === step ? "step" : null }, label)),
    ))),
  );
  const body = h("section", { class: "setup-body", "aria-labelledby": "setup-h" });
  const title = (t) => h("h1", { class: "title", id: "setup-h", tabindex: "-1" }, t);

  if (step === "folder") {
    body.append(
      title("Everything I keep lives in one folder I own."),
      h("p", { class: "path-line", dataset: { path: "" } }, showPath(doc.paths.library)),
      h("p", { class: "note" }, "Frames are files. The chemistry runs here, on this Mac."),
      checkList(doc),
    );
  } else if (step === "first-keep") {
    body.append(
      title("Keep something and it lands here."),
      h("p", { class: "note" }, "The first one shows up on the table as a matte frame, then gets its colour."),
      h("ul", { class: "ways", role: "list" }, [
        h("li", {}, [h("span", { class: "way-key" }, "taste add <link or file>"), " in a terminal"]),
        h("li", {}, "drop a file or a link anywhere on the table"),
        h("li", {}, [h("span", { class: "way-key" }, "⌃⌘K"), " and the Chrome button, once they are installed"]),
      ]),
    );
  } else if (step === "ai-tools") {
    body.append(
      title("AI tools are connected in the Lightwell checklist."),
      h("p", { class: "note" }, "It shows the files first, and nothing is written until you agree."),
      toolStatus(doc),
      h("p", {}, h("a", { href: "lightwell://setup", dataset: { act: "open-checklist" } }, "Open the checklist")),
    );
  } else if (step === "bring-in") {
    body.append(
      title("A folder I already keep can come in."),
      h("p", { class: "note" }, "The originals stay where they are."),
      h("p", {}, cmd("taste import <folder> --from folder")),
    );
  } else {
    body.append(
      title("The table is set."),
      h("p", { class: "note" }, "If something stops working: taste doctor."),
      h("p", {}, h("a", { href: "#/table", dataset: { act: "to-table" } }, "go to the table")),
    );
  }

  body.append(
    h("p", { class: "setup-nav" }, [
      prev ? backControl("back", hashFor.setup(prev)) : null,
      next ? h("a", { href: hashFor.setup(next), class: "quiet", dataset: { act: "next" } }, ["next", icon("next")]) : null,
      next ? h("a", { href: "#/table", class: "quiet" }, "skip setup") : null,
    ]),
  );
  root.append(body);
  return root;
}
