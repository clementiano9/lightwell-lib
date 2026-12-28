import { patch } from "../api.js";
import { announce, clear, h, icon, say } from "../dom.js";
import { applyAnswer, remember } from "../store.js";
import { doctor } from "../views/doctor-cache.js";

// What left this Mac (DR-13). `sent` and `returned` are the daemon's; the owner only switches on and off.
export function cloudState(f, { enabled, groups }) {
  // A failed answer still means the picture may have left.
  if (f.cloud === "sent" || f.cloud === "returned" || /^(ok$|error:)/.test(f.enrich?.stages?.cloud ?? "")) return "sent";
  if (!f.urls?.thumb) return f.cloud === "on" ? "waits" : "local";
  const mine = (f.strips ?? []).map((s) => groups.find((g) => g.slug === s)?.cloud);
  if (!enabled || mine.includes("off")) return f.cloud === "on" ? "waits" : "local";
  if (f.cloud === "on") return "goes";
  if (!mine.includes("on")) return "local";
  return f.cloud_by === "owner" ? "held" : "goes";
}

// The members that leave this Mac when `slug` is set to always. A failed call is tried again, so it counts.
export function wouldGo(members, groups, slug) {
  const as = groups.map((g) => (g.slug === slug ? { ...g, cloud: "on" } : g));
  return members.filter((f) => cloudState({ ...f, enrich: null }, { enabled: true, groups: as }) === "goes" && f.enrich?.stages?.cloud !== "ok").length;
}

export const claudeOn = () => doctor().then((d) => Boolean(d.config?.cloud?.enabled));

export const sentMark = (text) => h("p", { class: "sent", dataset: { cloudMark: "" } }, [icon("sent"), text]);

const LINE = { sent: "sent, for tags", goes: "waiting to go", waits: "not sent, off in Settings or in a group", local: "not sent", held: "stopped for this picture" };

// The mark for the page and the row for its details. Both follow one state, so they cannot disagree.
export function claudeParts(f, groups, { onChange } = {}) {
  let enabled = null;
  const mark = h("div", { class: "sent-slot", hidden: true });
  const row = h("span", { class: "cloud-row" });
  const draw = () => {
    const known = enabled !== null;
    const state = cloudState(f, { enabled: enabled ?? false, groups });
    clear(mark);
    mark.hidden = state !== "sent" && state !== "goes";
    if (!mark.hidden) mark.append(sentMark(state === "sent" ? "sent to Claude" : "goes to Claude"));
    clear(row);
    row.append(h("span", { dataset: { cloudState: state } }, known || state === "sent" ? LINE[state] : ""));
    if (state === "sent") return;
    const on = state === "goes" || state === "waits";
    row.append(" ", h("button", { type: "button", class: "link toggle", "aria-label": on ? "stop sending to Claude" : "send to Claude", onclick: () => flip(on) }, on ? "stop" : "send"));
  };
  async function flip(on) {
    try {
      remember(applyAnswer(f, await patch(`/api/clips/${encodeURIComponent(f.uid)}`, { cloud: on ? "off" : "on" })));
      draw();
      row.querySelector("button")?.focus();
      onChange?.(f);
      announce(on ? "Not going to Claude." : enabled ? "Going to Claude." : "On for this one. Claude is off in Settings.");
    } catch (e) {
      say(e.message, { assertive: true });
    }
  }
  draw();
  claudeOn().then((v) => {
    enabled = v;
    draw();
  });
  return { mark, row };
}
