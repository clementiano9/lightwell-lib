import { get, patch, post, qs } from "./api.js";
import { applyDimming, initRoving } from "./components/frame.js";
import { nudge, resetDials } from "./components/dials.js";
import { $, $$, announce, clear, copyText, debounce, h, keptMark, say } from "./dom.js";
import { dials, dialsOn, frames, local, on } from "./store.js";
import { go, hashFor, parse } from "./router.js";
import { composeTable, groupSection, quietNote, renderTable, TABLE_PINS, watchFinish, watchSeen } from "./views/table.js";

const AWAY_MS = 60 * 60 * 1000;
const BASES = new Set(["table", "sheets", "sweep", "group", "settings", "setup"]);
const TITLES = { table: "", sheets: "Sheets", sweep: "This week's sweep", group: "", settings: "Settings", setup: "Setup" };

const S = {
  data: null,
  tableEl: null,
  tableScroll: 0,
  stopSeen: null,
  stopFinish: null,
  baseName: null,
  baseId: null,
  baseEl: null,
  deepOpen: false,
  focusResults: false,
  deepQ: null,
  deepView: null,
  loupeOpen: false,
  loupeFrom: "#/table",
  loupeRow: [],
  loupeRowKey: "",
  loupeReturn: null,
  loupeOrigin: null,
  deepReturn: null,
  hiddenAt: 0,
  seq: 0,
  visitAt: Date.now(),
};

const base = () => $("#base");
const modules = {};
const load = (name) => (modules[name] ??= import(`./views/${name}.js`));

// ------------------------------------------------------------------ shell

function chrome(data) {
  $("#search").hidden = !data || data.total === 0;
  const dialsOk = Boolean(data?.dials);
  $("#dials").hidden = !dialsOk;
  $("#light-btn").hidden = !dialsOk;
  if (!dialsOk && dialsOn()) resetDials();
  syncDials();
  syncHint();
}

// The one-line hint under the header shows until the first slide, and stays gone after (storage permitting).
let hintSeen = local.get("dial-hint-seen", false) === true;

function syncDials() {
  $("#dials").toggleAttribute("data-set", dialsOn());
}

function syncHint() {
  const el = $("#dial-hint");
  el.classList.remove("is-fading");
  el.hidden = hintSeen || $("#dials").hidden || S.loupeOpen || S.baseName !== "table";
}

// A slide only fades the line and keeps its place, so nothing on the page moves under the hand. The line folds away with the next view.
function hintDone({ fold = false } = {}) {
  if (!hintSeen) {
    hintSeen = true;
    local.set("dial-hint-seen", true);
    $("#dial-hint").classList.add("is-fading");
  }
  if (fold) syncHint();
}

function unauthorized() {
  const app = $("#app");
  clear(app);
  app.append(
    h("main", { class: "gate", dataset: { view: "unauthorized" } }, [
      h("p", { class: "display" }, "This window has no key."),
      h("p", { class: "note" }, "Lightwell opens from a link only this Mac knows."),
      h("p", { class: "gate-line" }, ["Run ", h("code", {}, "taste open"), " in a terminal and the table opens signed in."]),
    ]),
  );
}

function offline(on_) {
  const el = $("#banner");
  if (!el) return;
  el.hidden = !on_;
  if (on_) el.textContent = "Lightwell isn't running. Open Lightwell from Applications, or run taste doctor.";
}

let healthTimer = 0;
document.addEventListener("lw:offline", () => {
  offline(true);
  clearTimeout(healthTimer);
  const poll = async () => {
    try {
      const r = await fetch("/health", { credentials: "same-origin" });
      if (r.ok) {
        offline(false);
        return;
      }
    } catch {
      /* still down */
    }
    healthTimer = setTimeout(poll, 4000);
  };
  healthTimer = setTimeout(poll, 4000);
});
document.addEventListener("lw:unauthorized", () => {
  S.unauthorized = true;
  unauthorized();
});

function setTitle(text) {
  document.title = text ? `${text} · Lightwell` : "Lightwell";
}

// ------------------------------------------------------------------ the table, one visit at a time

const tableActions = {
  open: (uid) => go(hashFor.loupe(uid)),
  putBack(frame) {
    const all = local.get("putback", {});
    all[frame.uid] = Date.now();
    local.set("putback", all);
    S.data.putBack = true;
    const old = $(".lead", S.tableEl);
    const fresh = renderTable(S.data, tableActions);
    old.replaceWith($(".lead", fresh));
    announce("Put back. Another one next time.");
    $("#lead-h", S.tableEl)?.focus?.();
  },
  regroup: (strip) => go(`#/group/${encodeURIComponent(strip.slug)}?regroup=1`),
  async pin(strip) {
    try {
      if (await pinFromElsewhere(strip)) $(`[data-ledge="pinned"][data-strip="${CSS.escape(strip.slug)}"] a`, S.tableEl)?.focus();
    } catch (e) {
      say(e.message, { assertive: true });
    }
  },
  async unpin(strip, sec) {
    try {
      await patch(`/api/strips/${encodeURIComponent(strip.slug)}`, { pinned: false });
    } catch (e) {
      say(e.message, { assertive: true });
      return;
    }
    const next = sec.nextElementSibling;
    sec.remove();
    S.data.rows = S.data.rows.filter((g) => g.strip.slug !== strip.slug);
    if (!S.data.rows.length && S.data.total > 1 && !$(".quiet-note", S.tableEl)) $(".handle", S.tableEl)?.before(quietNote());
    (next?.querySelector("a, button") ?? $(".handle a", S.tableEl))?.focus();
    say(`Unpinned. ${strip.title} is in Deep.`);
  },
  rename(strip, sec, trigger) {
    const link = $(".ledge-link", sec);
    const head = link.parentElement;
    const input = h("input", { class: "rename", type: "text", value: strip.title, "aria-label": `Rename ${strip.title}`, maxlength: "80" });
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const title = input.value.trim();
      input.replaceWith(link);
      head.hidden = false;
      if (save && title && title !== strip.title) {
        try {
          const info = await patch(`/api/strips/${encodeURIComponent(strip.slug)}`, { title });
          strip.title = info.title;
          link.textContent = info.title;
          say(`Renamed. The file name stays ${info.slug}.`);
        } catch (e) {
          say(e.message, { assertive: true });
        }
      }
      trigger.focus();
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
    link.replaceWith(input);
    input.focus();
    input.select();
  },
};

export async function pinFromElsewhere(strip) {
  const pinned = (await get("/api/strips")).items.filter((s) => s.pinned);
  if (pinned.length >= TABLE_PINS) {
    say("The table holds seven. Unpin one to make room.");
    return false;
  }
  await patch(`/api/strips/${encodeURIComponent(strip.slug)}`, { pinned: true });
  await refreshPinned();
  announce("Pinned to the table, at the bottom.");
  return true;
}

export async function refreshPinned() {
  if (!S.data) return;
  const fresh = new Set([...S.data.fresh.map((f) => f.uid), S.data.lead?.uid].filter(Boolean));
  const stripsRes = await get("/api/strips");
  const pinned = stripsRes.items.filter((s) => s.pinned).sort((a, b) => a.order - b.order).slice(0, TABLE_PINS);
  const known = new Map(S.data.rows.map((g) => [g.strip.slug, g]));
  const rows = [];
  const { pages: pg } = await import("./api.js");
  for (const strip of pinned) {
    let g = known.get(strip.slug);
    if (!g) {
      const members = await pg("/api/clips", { strip: strip.slug }, 300);
      members.sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1));
      const freq = new Map();
      for (const f of members) for (const t of f.tags ?? []) freq.set(t, (freq.get(t) ?? 0) + 1);
      members.forEach((f) => frames.set(f.uid, f));
      g = { strip, members, tags: [...freq].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t) };
    }
    g.strip = strip;
    g.face = g.members.filter((f) => !fresh.has(f.uid)).slice(0, 18);
    rows.push(g);
  }
  S.data.rows = rows;
  if (rows.length) S.data.offered = [];
  if (!S.tableEl) return;
  $$('[data-ledge="pinned"]', S.tableEl).forEach((n) => n.remove());
  if (rows.length) $$('[data-ledge="offered"]', S.tableEl).forEach((n) => n.remove());
  const before = $('[data-ledge="deep"]', S.tableEl) ?? null;
  const hasNote = $(".quiet-note", S.tableEl);
  rows.forEach((g, i) => {
    const sec = groupSection(g, tableActions, i);
    if (before) before.before(sec);
    else S.tableEl.append(sec);
  });
  if (rows.length && hasNote) hasNote.remove();
  initRoving(S.tableEl);
}

async function newVisit({ keepRoute = true } = {}) {
  S.stopSeen?.();
  S.stopFinish?.();
  const seq = ++S.seq;
  let data;
  try {
    data = await composeTable();
  } catch (e) {
    if (e.status === 401) return;
    throw e;
  }
  if (seq !== S.seq) return;
  S.data = data;
  S.unauthorized = false;
  S.visitAt = Date.now();
  chrome(data);
  const el = renderTable(data, tableActions);
  el.hidden = Boolean(S.baseName && S.baseName !== "table");
  if (S.tableEl) S.tableEl.replaceWith(el);
  S.tableEl = el;
  if (!S.tableEl.isConnected) base().append(el);
  initRoving(el);
  S.stopSeen = watchSeen(el, base());
  S.stopFinish = watchFinish(el, () => !S.tableEl?.isConnected);
  local.set("last-visit", new Date().toISOString());
  if (!keepRoute) go(hashFor.table());
}

// The one way a frame enters Fresh after a visit began: skips any uid already known or on screen, and claims it before any await.
async function admitFresh(list, { announceIt = false } = {}) {
  if (!S.data || !S.tableEl) return [];
  const onScreen = (uid) => Boolean($(`[data-frame="${CSS.escape(uid)}"]`, S.tableEl));
  const incoming = [];
  for (const f of list) {
    if (S.data.known.has(f.uid) || onScreen(f.uid)) continue;
    S.data.known.add(f.uid);
    frames.set(f.uid, f);
    incoming.push(f);
  }
  if (!incoming.length) return [];
  const data = S.data;
  if (data.total === 0) {
    await newVisit();
    return incoming;
  }
  const { frameItem } = await import("./components/frame.js");
  if (S.data !== data || !S.tableEl) return incoming;
  const fresh = incoming.filter((f) => !onScreen(f.uid));
  if (!fresh.length) return incoming;
  data.fresh = [...fresh, ...data.fresh].slice(0, 24);
  data.total = Math.max(data.total, 2);
  const row = $('[data-ledge="fresh"] .row', S.tableEl);
  if (row) {
    for (const f of [...fresh].reverse()) row.prepend(frameItem(f, { row: "fresh" }));
  } else {
    const built = renderTable({ ...data, rows: [], offered: [], lead: null }, tableActions);
    const sec = $('[data-ledge="fresh"]', built);
    const lead = $(".lead", S.tableEl);
    if (sec) (lead ? lead.after(sec) : S.tableEl.firstChild.after(sec));
  }
  initRoving(S.tableEl);
  if (announceIt) announce("New frames are on Fresh.");
  return incoming;
}

// LS-03: coming to the front inside a visit may only add frames at the left end of Fresh.
async function frontReturn({ quiet = false } = {}) {
  if (!S.data || S.unauthorized) return;
  if (S.returning) {
    if (!quiet) S.returnAgain = true;
    return;
  }
  S.returning = true;
  try {
    const r = await get(`/api/clips${qs({ limit: 24 })}`);
    if (!S.data) return;
    if (S.data.total === 0) {
      if (r.items.length) await newVisit();
      return;
    }
    await admitFresh(r.items, { announceIt: !quiet });
  } catch {
    /* offline: the banner says so */
  } finally {
    S.returning = false;
    if (S.returnAgain) {
      S.returnAgain = false;
      frontReturn();
    }
  }
}

// ------------------------------------------------------------------ base views, deep drawer, loupe

async function showBase(name, id, params) {
  const same = S.baseName === name && S.baseId === id && name === "table";
  if (same) {
    $("#base").scrollTop = S.tableScroll;
    return;
  }
  if (S.baseName === "table" && S.tableEl && !S.tableEl.hidden) S.tableScroll = base().scrollTop;
  if (S.baseEl) {
    S.baseEl.destroy?.();
    S.baseEl.remove();
    S.baseEl = null;
  }
  S.baseName = name;
  S.baseId = id;
  if (name === "table") {
    if (!S.tableEl) await newVisit();
    S.tableEl.hidden = false;
    base().scrollTop = S.tableScroll;
    setTitle("");
    return;
  }
  if (S.tableEl) S.tableEl.hidden = true;
  const mod = await load(name === "group" ? "strip" : name);
  const seq = S.seq;
  const el = await mod.render({ id, params, go });
  if (S.baseName !== name || S.baseId !== id) return;
  void seq;
  base().append(el);
  S.baseEl = el;
  base().scrollTop = 0;
  initRoving(el);
  applyDimming(el);
  setTitle(el.dataset.title || TITLES[name] || "");
  const target = $("h1", el);
  if (target && !S.loupeOpen && !S.deepOpen) {
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
}

async function openDeep(q) {
  const layer = $("#deep");
  if (!S.deepOpen) {
    const a = document.activeElement;
    S.deepReturn = a && base().contains(a) ? selectorOf(a) : "[data-handle]";
    S.deepOpen = true;
    layer.hidden = false;
    base().inert = true;
  }
  const mod = await load("deep");
  if (!S.deepView) {
    S.deepView = mod.createDeep(layer);
  }
  await S.deepView.show(q);
  initRoving(layer);
  applyDimming(layer);
  setTitle(q ? `${q}` : "Deep");
  if (S.focusResults) {
    S.focusResults = false;
    const first = $("button.frame", layer);
    if (first) {
      first.focus({ preventScroll: true });
      return;
    }
  }
  const a = document.activeElement;
  if (!a || a === document.body || base().contains(a)) {
    const t = $("h1", layer) ?? $("button, a", layer);
    t?.focus({ preventScroll: true });
  }
}

function closeDeep() {
  S.deepOpen = false;
  S.deepQ = null;
  S.deepView?.close();
  S.deepView = null;
  const layer = $("#deep");
  layer.hidden = true;
  clear(layer);
  base().inert = false;
}

async function openLoupe(uid) {
  const layer = $("#loupe");
  if (!S.loupeOpen) {
    S.loupeOpen = true;
    layer.hidden = false;
    base().inert = true;
    $("#deep").inert = true;
  }
  const mod = await load("loupe");
  const originRect = S.loupeOrigin;
  S.loupeOrigin = null;
  await mod.renderLoupe(layer, uid, { row: S.loupeRow, rowKey: S.loupeRowKey, step: stepLoupe, close: closeLoupeRoute, from: S.loupeFrom, originRect });
  setTitle(frames.get(uid)?.title ?? "");
  $("h1", layer)?.focus({ preventScroll: true });
}

function closeLoupe() {
  S.loupeOpen = false;
  const layer = $("#loupe");
  layer.hidden = true;
  delete layer.dataset.shown;
  clear(layer);
  $("#deep").inert = false;
  base().inert = S.deepOpen;
}

function closeLoupeRoute() {
  go(S.loupeFrom || hashFor.table());
}

function stepLoupe(d) {
  const uid = parse().id;
  const i = S.loupeRow.indexOf(uid);
  const next = S.loupeRow[i + d];
  if (!next) return;
  S.loupeReturn = `[data-row="${S.loupeRowKey}"][data-frame="${next}"]`;
  go(hashFor.loupe(next), { replace: true });
}

function selectorOf(el) {
  if (el.matches?.("button.frame[data-frame]")) return `button.frame[data-row="${el.dataset.row}"][data-frame="${el.dataset.frame}"]`;
  if (el.id) return `#${CSS.escape(el.id)}`;
  if (el.dataset?.handle !== undefined) return "[data-handle]";
  return "[data-handle]";
}

function restore(sel) {
  const apply = () => {
    const el = sel && document.querySelector(sel);
    if (el && !el.closest("[inert]") && !el.closest("[hidden]")) {
      if (!el.matches("a[href],button,input,[tabindex]")) el.tabIndex = -1;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      return true;
    }
    return false;
  };
  if (apply()) return;
  requestAnimationFrame(() => {
    if (!apply()) $("#main").focus({ preventScroll: true });
  });
}

let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  const r = parse();
  const wasLoupe = S.loupeOpen;
  const wasDeep = S.deepOpen;
  if (r.name === "loupe") {
    if (!S.baseName) await showBase("table", null);
    if (seq !== routeSeq) return;
    await openLoupe(r.id);
  } else {
    if (S.loupeOpen) closeLoupe();
    if (r.name === "deep") {
      await showBase("table", null);
      if (seq !== routeSeq) return;
      await openDeep(r.q);
    } else {
      if (S.deepOpen) closeDeep();
      const name = BASES.has(r.name) ? r.name : "table";
      if (!(await maybeSetup(name))) await showBase(name, name === "table" ? null : r.id, r.params);
    }
  }
  if (seq !== routeSeq) return;
  const q = $("#q");
  if (document.activeElement !== q) q.value = r.name === "deep" ? r.q : r.name === "loupe" ? q.value : "";
  if (wasLoupe && !S.loupeOpen && location.hash === S.loupeFrom) restore(S.loupeReturn);
  else if (wasDeep && !S.deepOpen && S.baseName === "table") restore(S.deepReturn);
  for (const a of $$(".places a")) {
    const on_ = a.dataset.place === S.baseName && !S.deepOpen && !S.loupeOpen;
    if (on_) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  checkDialNote();
  syncDials();
  syncHint();
}

// First run only: an empty library on a browser that has never been through Setup lands there once.
async function maybeSetup(name) {
  if (name !== "table" || local.get("setup-seen", false) || !S.data) return false;
  if (S.data.total !== 0) {
    local.set("setup-seen", true);
    return false;
  }
  local.set("setup-seen", true);
  go(hashFor.setup(), { replace: true });
  return true;
}

// ------------------------------------------------------------------ frames: roving focus, opening, dials

function rove(btn, key) {
  const list = btn.closest("ul");
  const btns = $$("button.frame", list);
  const i = btns.indexOf(btn);
  let target = null;
  if (key === "ArrowRight") target = btns[i + 1];
  else if (key === "ArrowLeft") target = btns[i - 1];
  else if (key === "Home") target = btns[0];
  else if (key === "End") target = btns[btns.length - 1];
  else {
    const layer = btn.closest("#loupe, #deep, #base");
    const lists = $$("ul.row, ul.grid, ul.lead-frame", layer).filter((x) => x.querySelector("button.frame"));
    const next = lists[lists.indexOf(list) + (key === "ArrowDown" ? 1 : -1)];
    if (next) {
      const x = btn.getBoundingClientRect().left;
      let best = 1e9;
      for (const c of $$("button.frame", next)) {
        const d = Math.abs(c.getBoundingClientRect().left - x);
        if (d < best) {
          best = d;
          target = c;
        }
      }
    }
  }
  if (target) {
    target.focus();
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function openFrame(btn) {
  const list = btn.closest("ul");
  S.loupeRow = list ? $$("button.frame", list).map((b) => b.dataset.frame) : [btn.dataset.frame];
  S.loupeRowKey = btn.dataset.row;
  if (!S.loupeOpen) {
    S.loupeFrom = location.hash || "#/table";
    S.loupeReturn = selectorOf(btn);
    S.loupeOrigin = btn.getBoundingClientRect();
  }
  go(hashFor.loupe(btn.dataset.frame));
}

function checkDialNote() {
  const note = $("#dial-note");
  if (!dialsOn() || S.loupeOpen) {
    note.hidden = true;
    return;
  }
  const layer = S.deepOpen ? $("#deep") : base();
  const list = $$("button.frame", layer).filter((b) => !b.closest("[hidden]"));
  const all = list.length > 0 && list.every((b) => b.classList.contains("dim"));
  if (!all) {
    note.hidden = true;
    return;
  }
  const t = dials.temperature;
  const b = dials.brightness;
  const word = Math.abs(t - 0.5) > 0.05 ? (t > 0.5 ? "warm" : "cool") : b > 0.5 ? "bright" : "dark";
  note.replaceChildren("Nothing this " + word + " yet. ", h("button", { type: "button", class: "link", onclick: resetDials }, "reset"));
  note.hidden = false;
}

on("pinned-changed", () => {
  refreshPinned().catch(() => {});
});

on("dials", (d) => {
  applyDimming(document);
  checkDialNote();
  if (d?.user) hintDone();
  syncDials();
});

$("#dial-hint-ok").addEventListener("click", () => {
  hintDone({ fold: true });
  $("#main").focus({ preventScroll: true });
});

$("#dial-reset").addEventListener("click", () => {
  resetDials();
  announce("Colour and light are back in the middle.");
  $("[data-dial=temperature]")?.focus({ preventScroll: true });
});

// ------------------------------------------------------------------ search over the glass

const runSearch = debounce(() => {
  const v = $("#q").value.trim();
  if (parse().name !== "deep") {
    if (v) go(hashFor.deep(v));
    return;
  }
  go(hashFor.deep(v), { replace: true });
}, 150);

$("#search").addEventListener("submit", (e) => {
  e.preventDefault();
  if ($("#q").value.trim()) S.focusResults = true;
  runSearch.flush();
});
$("#q").addEventListener("input", runSearch);

$("#light-btn").addEventListener("click", () => {
  const top = $("#top");
  const open = !top.classList.contains("show-light");
  top.classList.toggle("show-light", open);
  $("#light-btn").setAttribute("aria-expanded", String(open));
});

// ------------------------------------------------------------------ events

document.addEventListener("click", (e) => {
  const btn = e.target.closest?.("button.frame[data-frame]");
  if (btn) {
    e.preventDefault();
    openFrame(btn);
  }
});

document.addEventListener("focusin", (e) => {
  const b = e.target;
  if (b.matches?.("button.frame")) {
    const list = b.closest("ul");
    if (list) for (const x of $$("button.frame", list)) x.tabIndex = x === b ? 0 : -1;
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") S.hiddenAt = Date.now();
  else if (S.hiddenAt && Date.now() - S.hiddenAt >= AWAY_MS) {
    S.hiddenAt = 0;
    newVisit().then(() => route());
  } else if (S.hiddenAt) {
    S.hiddenAt = 0;
    frontReturn();
  }
});

window.addEventListener("focus", () => {
  if (document.visibilityState === "visible" && !S.hiddenAt) frontReturn();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) frontReturn();
});

// New keeps from elsewhere slide in at the left of Fresh while the window is visible: no motion, no count.
setInterval(() => {
  if (document.visibilityState === "visible") frontReturn({ quiet: true });
}, 3000);

window.addEventListener("hashchange", route);

document.addEventListener("keydown", (e) => {
  const t = e.target;
  const inField = t.closest?.("input[type=text], input[type=search], textarea, [contenteditable=true]");
  if (e.altKey && !e.metaKey && !e.ctrlKey && /^Digit[1-5]$/.test(e.code)) {
    e.preventDefault();
    go(["#/table", "#/deep", "#/sheets", "#/sweep", "#/settings"][Number(e.code.slice(5)) - 1]);
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey) {
    const map = { ArrowLeft: ["temperature", -1], ArrowRight: ["temperature", 1], ArrowUp: ["brightness", -1], ArrowDown: ["brightness", 1] };
    if (map[e.key]) {
      e.preventDefault();
      const [kind, dir] = map[e.key];
      nudge(kind, dir);
      return;
    }
    if (e.key === "0" || e.code === "Digit0") {
      e.preventDefault();
      resetDials();
      return;
    }
  }
  if (e.key === "Escape") {
    onEscape(e);
    return;
  }
  if (inField) return;
  if (e.metaKey || e.ctrlKey || e.altKey) {
    metaKeys(e);
    return;
  }
  if (S.loupeOpen) {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (t.closest?.("lw-dial, [role=slider], select")) return;
      e.preventDefault();
      stepLoupe(e.key === "ArrowLeft" ? -1 : 1);
    }
    return;
  }
  if (t.matches?.("button.frame") && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
    e.preventDefault();
    rove(t, e.key);
    return;
  }
  const r = parse();
  if ((r.name === "table" || r.name === "deep") && !$("#search").hidden) {
    if (e.key === "/") {
      e.preventDefault();
      $("#q").focus();
      return;
    }
    if (e.key.length === 1 && e.key !== " " && !t.closest?.("button, a, select, lw-dial, input")) {
      e.preventDefault();
      const q = $("#q");
      q.focus();
      q.value += e.key;
      runSearch();
    }
  }
});

function metaKeys(e) {
  const t = e.target;
  const frame = t.closest?.("button.frame[data-frame]");
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "c" && !e.shiftKey && !window.getSelection()?.toString()) {
    const uid = frame?.dataset.frame ?? (S.loupeOpen ? parse().id : null);
    const f = uid && frames.get(uid);
    if (f?.path) {
      e.preventDefault();
      copyText(f.path).then(() => say("Copied."));
    }
    return;
  }
  if (mod && e.key === "Backspace") {
    const uid = frame?.dataset.frame ?? (S.loupeOpen ? parse().id : null);
    if (uid) {
      e.preventDefault();
      import("./views/loupe.js").then((m) => m.letGo(uid, { after: S.loupeOpen ? closeLoupeRoute : null, row: S.loupeRow }));
    }
    return;
  }
  const head = t.closest?.(".ledge-head");
  const sec = head?.closest('[data-ledge="pinned"]');
  if (mod && e.shiftKey && sec) {
    if (e.key.toLowerCase() === "p") {
      e.preventDefault();
      const g = S.data.rows.find((x) => x.strip.slug === sec.dataset.strip);
      if (g) tableActions.unpin(g.strip, sec);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      moveRow(sec, e.key === "ArrowUp" ? -1 : 1);
    }
  }
}

export async function moveRow(sec, dir) {
  const rows = S.data.rows;
  const i = rows.findIndex((g) => g.strip.slug === sec.dataset.strip);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= rows.length) return;
  const order = rows.map((_, k) => k);
  const a = rows[i].strip;
  const b = rows[j].strip;
  try {
    await patch(`/api/strips/${encodeURIComponent(a.slug)}`, { order: order[j] });
    await patch(`/api/strips/${encodeURIComponent(b.slug)}`, { order: order[i] });
  } catch (e) {
    say(e.message, { assertive: true });
    return;
  }
  [rows[i], rows[j]] = [rows[j], rows[i]];
  rows.forEach((g, k) => (g.strip.order = k));
  const other = dir < 0 ? sec.previousElementSibling : sec.nextElementSibling;
  if (dir < 0) other.before(sec);
  else other.after(sec);
  $("a", sec)?.focus();
  announce(`${a.title} moved ${dir < 0 ? "up" : "down"}.`);
}

function onEscape(e) {
  const active = document.activeElement;
  const head = active?.closest?.(".ledge-head");
  if (head && !head.classList.contains("dismissed") && (head.matches(":hover") || head.matches(":focus-within"))) {
    head.classList.add("dismissed");
    return;
  }
  if (active?.classList?.contains("rename")) return;
  if (S.loupeOpen) {
    const layer = $("#loupe");
    if (active && active !== document.body && (active.matches("input, textarea") && layer.contains(active))) return;
    closeLoupeRoute();
    return;
  }
  const q = $("#q");
  if (document.activeElement === q && q.value) {
    q.value = "";
    if (S.deepOpen) go(hashFor.deep(""), { replace: true });
    return;
  }
  if (S.deepOpen) {
    go(hashFor.table());
    return;
  }
  if (S.baseName && S.baseName !== "table") go(hashFor.table());
  void e;
}

document.addEventListener("mouseout", (e) => {
  const head = e.target.closest?.(".ledge-head.dismissed");
  if (head && !head.contains(e.relatedTarget)) head.classList.remove("dismissed");
});
document.addEventListener("focusout", (e) => {
  const head = e.target.closest?.(".ledge-head.dismissed");
  if (head && !head.contains(e.relatedTarget)) head.classList.remove("dismissed");
});

// Dropping files or links on the window keeps them at once and puts them at the left of Fresh (LS-01).
let dragDepth = 0;
const dropTarget = () => $("#app");
document.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types?.some((t) => t === "Files" || t === "text/uri-list")) return;
  dragDepth++;
  dropTarget().classList.add("dropping");
});
document.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropTarget().classList.remove("dropping");
});
document.addEventListener("dragover", (e) => {
  if (dropTarget().classList.contains("dropping")) e.preventDefault();
});
document.addEventListener("drop", async (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropTarget().classList.remove("dropping");
  const files = [...(e.dataTransfer?.files ?? [])];
  const url = e.dataTransfer?.getData("text/uri-list")?.split("\n").find((l) => l && !l.startsWith("#"));
  let marked = false;
  const keep = async (body) => {
    try {
      const k = await post("/api/clips", { ...body, via: "drop", mark: false });
      if (!marked) {
        marked = true;
        keptMark(k.mark?.label ?? "kept · fresh");
      }
      if (!k.duplicate) {
        await admitFresh([{ uid: k.uid, id: k.id, state: k.state, type: k.type, title: k.title, captured_at: new Date().toISOString() }]);
        settleTile(k.uid);
      }
      return true;
    } catch (err) {
      say(err.message, { assertive: true });
      return false;
    }
  };
  const done = await Promise.all(
    files.map(async (file) => {
      if (!file.size) {
        say("That file is empty, so it was not kept.", { assertive: true });
        return false;
      }
      try {
        return await keep({ kind: "file", data_b64: await toBase64(file), mime: file.type, name: file.name });
      } catch (err) {
        say(err.message, { assertive: true });
        return false;
      }
    }),
  );
  if (url && !done.some(Boolean)) await keep({ kind: "url", url: url.trim() });
});

// The tile shows from the POST answer; the full frame follows and finishes it in place.
async function settleTile(uid) {
  try {
    const f = await get(`/api/clips/${encodeURIComponent(uid)}`);
    frames.set(uid, f);
    const btn = S.tableEl && $(`button.frame[data-frame="${CSS.escape(uid)}"]`, S.tableEl);
    if (btn) (await import("./components/frame.js")).refinish(btn, f);
  } catch {
    /* the finish poll catches up */
  }
}

async function toBase64(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function currentState() {
  return S;
}

export { tableActions, openFrame };

// ------------------------------------------------------------------ start

async function boot() {
  try {
    await newVisit();
  } catch (e) {
    if (e.status !== 401) throw e;
    return;
  }
  await route();
  document.documentElement.dataset.ready = "1";
  requestAnimationFrame(() => requestAnimationFrame(() => performance.mark("lw-table-painted")));
  setTimeout(() => import("./views/doctor-cache.js").then((m) => m.doctor()), 1500);
}

boot();
