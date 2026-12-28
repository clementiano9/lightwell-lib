import { doctor } from "./doctor-cache.js";
import { backControl } from "../components/back.js";
import { copyText, h, icon, iconButton, say } from "../dom.js";
import { showPath } from "../fmt.js";
import { hashFor } from "../router.js";
import { checks } from "./settings.js";

const STEPS = [
  ["folder", "folder"],
  ["first-keep", "first keep"],
  ["ai-tools", "AI tools"],
  ["bring-in", "bring in"],
  ["done", "done"],
];

const WAYS = [["part of the screen", "⌃⌘K, then drag"], ["a web page", "the Lightwell button in Chrome"], ["a file", "drop it on the menu bar icon"], ["from the terminal", "taste add <file or link>"]];
const TOOLS = [["claude", "Claude Code"], ["codex", "Codex"], ["gemini", "Gemini CLI"], ["cursor", "Cursor"]];
const TOOL_STATE = { installed: "connected", "installed-unverified": "connected", partial: "partly connected" };

function toolStatus(doc) {
  const by = new Map((doc.integrations ?? []).map((i) => [i.harness, i.status]));
  return h("ul", { class: "ways tools", role: "list", dataset: { tools: "" } }, TOOLS.map(([k, name]) =>
    h("li", { dataset: { tool: k } }, [h("span", { class: "way-key" }, name), h("span", {}, TOOL_STATE[by.get(k)] ?? "not connected")]),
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
      checks(doc, { notes: false }), // only what stops Lightwell from working; the rest is in Settings
    );
  } else if (step === "first-keep") {
    body.append(
      title("Keep something and it lands here."),
      h("ul", { class: "ways keep-ways", role: "list" }, WAYS.map(([what, how]) => h("li", {}, [h("span", { class: "way-key" }, what), h("span", {}, how)]))),
    );
  } else if (step === "ai-tools") {
    body.append(
      title(doc.integrations?.some((i) => i.harness === "claude" && i.every_prompt) ? "Claude gets references on every design prompt." : "Claude asks for references when it needs them."),
      toolStatus(doc),
      h("p", {}, h("a", { href: "lightwell://setup", dataset: { act: "open-checklist" } }, "open the checklist")),
    );
  } else if (step === "bring-in") {
    body.append(
      title("A folder I already keep can come in."),
      h("p", { class: "setup-cmd" }, [h("span", { class: "path-line" }, "taste import <folder> --from folder"), iconButton("copy", "Copy the import command", () => copyText("taste import <folder> --from folder").then(() => say("Copied.", { ms: 1400 })), { class: "s" })]),
    );
  } else {
    body.append(
      title("The table is set."),
      h("p", {}, h("a", { href: "#/table", dataset: { act: "to-table" } }, "table")),
    );
  }

  body.append(
    h("p", { class: "setup-nav" }, [
      prev ? backControl("back", hashFor.setup(prev), "Back a step") : null,
      next ? h("a", { href: hashFor.setup(next), class: "word", dataset: { act: "next" } }, ["next", icon("next")]) : null,
      next ? h("a", { href: "#/table", class: "word" }, "skip") : null,
    ]),
  );
  root.append(body);
  return root;
}
