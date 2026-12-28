import { get, patch, post, qs } from "./api.js";
import { clipsChanged, initClips } from "./components/clips.js";
import { nudge, resetDials } from "./components/dials.js";
import { applyDimming, frameItem, initRoving } from "./components/frame.js";
import { hideTip, initTips, tipShown } from "./components/tips.js";
import { forgetPlaces, layoutWalls, watchWalls } from "./components/wall.js";
import { $, $$, announce, clear, copyText, debounce, h, keptMark, say } from "./dom.js";
import { dials, dialsOn, frames, local, on } from "./store.js";
import { go, hashFor, parse } from "./router.js";
import { composeTable, renderTable, TABLE_PINS, watchFinish, watchSeen } from "./views/table.js";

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
const DEEP_LINK = '.places a[data-place="deep"]';
const modules = {};
const load = (name) => (modules[name] ??= import(`./views/${name}.js`));

// ------------------------------------------------------------------ shell

function chrome(data) {
  $("#search").hidden = !data || data.total === 0;
  const dialsOk = Boolean(data?.dials);
  $("#light-btn").hidden = !dialsOk;
  if (!dialsOk) {
    showDials(false);
    if (dialsOn()) resetDials();
  }
  syncDials();
}

function syncDials() {
  $("#dials").toggleAttribute("data-set", dialsOn());
  $("#light-btn").classList.toggle("is-set", dialsOn());
}

const dialsOpen = () => !$("#dials").hidden;
function showDials(open) {
  const panel = $("#dials");
  const btn = $("#light-btn");
  panel.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (!open) return;
  const b = btn.getBoundingClientRect();
  const a = $("#app").getBoundingClientRect();
  panel.style.left = `${Math.max(8, Math.min(b.left - a.left, a.width - panel.offsetWidth - 8))}px`;
  panel.style.top = `${b.bottom - a.top + 4}px`;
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
    old.replaceWith($(".lead", renderTable({ ...S.data, fresh: [], rows: [], offered: [] }, tableActions)));
    layoutWalls(S.tableEl, true);
    announce("Put back. Another one next time.");
    $("#main").focus({ preventScroll: true });
  },
  async pin(strip) {
    try {
      if (await pinFromElsewhere(strip)) $(`[data-ledge="pinned"][data-strip="${CSS.escape(strip.slug)}"] a`, S.tableEl)?.focus();
    } catch (e) {
      say(e.message, { assertive: true });
    }
  },
  // Changes the name where it stands, so nothing on the table moves.
  async rename(strip, title) {
    try {
      Object.assign(strip, await patch(`/api/strips/${encodeURIComponent(strip.slug)}`, { title }));
    } catch (e) {
      say(e.message, { assertive: true });
      return false;
    }
    const sec = $(`[data-ledge][data-strip="${CSS.escape(strip.slug)}"]`, S.tableEl);
    if (sec) {
      $(".ledge-link", sec).textContent = strip.title;
      $("[data-act=rename]", sec).setAttribute("aria-label", `Rename ${strip.title}`);
      const pin = $("[data-act=pin], [data-act=unpin]", sec);
      pin.setAttribute("aria-label", pin.dataset.act === "unpin" ? `Unpin ${strip.title}` : `Pin ${strip.title} to the table`);
      $("ul.wall", sec)?.setAttribute("aria-label", `${strip.title}, ${pin.dataset.act === "unpin" ? "pinned group" : "a group not on the table"}`);
    }
    import("./views/loupe.js").then((m) => m.dropStripCache());
    announce("Saved.");
    return true;
  },
  async unpin(strip) {
    try {
      await patch(`/api/strips/${encodeURIComponent(strip.slug)}`, { pinned: false });
    } catch (e) {
      say(e.message, { assertive: true });
      return;
    }
    const i = S.data.rows.findIndex((g) => g.strip.slug === strip.slug);
    S.data.rows = S.data.rows.filter((g) => g.strip.slug !== strip.slug);
    repaintTable();
    const next = S.data.rows[Math.min(i, S.data.rows.length - 1)];
    (next ? $(`[data-strip="${CSS.escape(next.strip.slug)}"] a`, S.tableEl) : $(".places a"))?.focus({ preventScroll: true });
    say(`Unpinned. ${strip.title} is in Deep.`);
  },
};

// Pins changed: the same visit, set again from what is already loaded. Frames of the other rows keep their order.
function repaintTable() {
  const el = renderTable(S.data, tableActions);
  mountTable(el);
}

function mountTable(el) {
  S.stopSeen?.();
  S.stopFinish?.();
  el.hidden = Boolean(S.baseName && S.baseName !== "table");
  const top = base().scrollTop;
  if (S.tableEl?.isConnected) S.tableEl.replaceWith(el);
  else base().append(el);
  S.tableEl = el;
  layoutWalls(el);
  if (!el.hidden) base().scrollTop = top;
  applyDimming(el);
  initRoving(el);
  S.stopSeen = watchSeen(el, base());
  S.stopFinish = watchFinish(el, () => !S.tableEl?.isConnected || S.tableEl !== el);
  clipsChanged();
}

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
    g.face = g.members.filter((f) => !fresh.has(f.uid)).slice(0, 24);
    rows.push(g);
  }
  S.data.rows = rows;
  if (rows.length) S.data.offered = [];
  if (S.tableEl) repaintTable();
}

async function newVisit({ keepRoute = true } = {}) {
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
  forgetPlaces();
  chrome(data);
  mountTable(renderTable(data, tableActions));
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
  data.fresh = [...incoming, ...data.fresh].slice(0, 24);
  data.total = Math.max(data.total, 2);
  const wall = $('[data-ledge="fresh"] ul.wall', S.tableEl);
  if (wall) {
    for (const f of [...incoming].reverse()) wall.prepend(frameItem(f, { row: "fresh" }));
    layoutWalls(S.tableEl);
  } else repaintTable();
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
  if (same) return;
  if (S.baseName === name && name === "settings" && S.baseEl) {
    S.baseId = id;
    S.baseEl.goTo?.(id);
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
  const visit = (S.visit = {}); // a page that arrives after a newer one was asked for is dropped
  if (name === "table") {
    if (!S.tableEl) await newVisit();
    S.tableEl.hidden = false;
    layoutWalls(S.tableEl);
    base().scrollTop = S.tableScroll;
    setTitle("");
    return;
  }
  if (S.tableEl) S.tableEl.hidden = true;
  const mod = await load(name === "group" ? "strip" : name);
  const el = await mod.render({ id, params, go });
  if (S.visit !== visit) return;
  base().append(el);
  S.baseEl = el;
  base().scrollTop = 0;
  layoutWalls(el);
  initRoving(el);
  applyDimming(el);
  setTitle(el.dataset.title || TITLES[name] || "");
  const target = $("h1", el);
  if (target && !S.loupeOpen && !S.deepOpen) {
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
  if (id) el.goTo?.(id);
}

async function openDeep(q, type) {
  const layer = $("#deep");
  if (!S.deepOpen) {
    const a = document.activeElement;
    S.deepReturn = a && base().contains(a) ? selectorOf(a) : DEEP_LINK;
    S.deepOpen = true;
    layer.hidden = false;
    base().inert = true;
  }
  const mod = await load("deep");
  if (!S.deepView) {
    S.deepView = mod.createDeep(layer);
  }
  await S.deepView.show(q, type);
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
    for (const id of ["top", "main", "dials"]) $(`#${id}`).inert = true;
    showDials(false);
  }
  const mod = await load("loupe");
  const originRect = S.loupeOrigin;
  S.loupeOrigin = null;
  await mod.renderLoupe(layer, uid, { row: S.loupeRow, rowKey: S.loupeRowKey, step: stepLoupe, close: closeLoupeRoute, from: S.loupeFrom, originRect });
  clipsChanged();
  setTitle(frames.get(uid)?.title ?? "");
  const note = parse().params.get("note") === "1" && $("[data-note]", layer);
  if (note) note.focus();
  else $("h1", layer)?.focus({ preventScroll: true });
}

function closeLoupe() {
  S.loupeOpen = false;
  const layer = $("#loupe");
  layer.hidden = true;
  delete layer.dataset.shown;
  clear(layer);
  for (const id of ["top", "main", "dials"]) $(`#${id}`).inert = false;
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
  S.loupeStepped = true;
  go(hashFor.loupe(next), { replace: true });
}

function selectorOf(el) {
  if (el.matches?.("button.frame[data-frame]")) return `button.frame[data-row="${el.dataset.row}"][data-frame="${el.dataset.frame}"]`;
  if (el.id) return `#${CSS.escape(el.id)}`;
  return DEEP_LINK;
}

function restore(sel, still = false) {
  const apply = () => {
    const el = sel && document.querySelector(sel);
    if (el && !el.closest("[inert]") && !el.closest("[hidden]")) {
      if (!el.matches("a[href],button,input,[tabindex]")) el.tabIndex = -1;
      el.focus({ preventScroll: true });
      if (!still) el.scrollIntoView({ block: "nearest", inline: "nearest" });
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
      await openDeep(r.q, r.params.get("type") ?? "");
    } else {
      if (S.deepOpen) closeDeep();
      const name = BASES.has(r.name) ? r.name : "table";
      if (!(await maybeSetup(name))) await showBase(name, name === "table" ? null : r.id, r.params);
    }
  }
  if (seq !== routeSeq) return;
  hideTip();
  clipsChanged();
  const q = $("#q");
  if (document.activeElement !== q) q.value = r.name === "deep" ? r.q : r.name === "loupe" ? q.value : "";
  $("#clear").hidden = !q.value;
  if (wasLoupe && !S.loupeOpen && location.hash === S.loupeFrom) restore(S.loupeReturn, !S.loupeStepped); // back on the same print: nothing moves
  else if (wasDeep && !S.deepOpen && S.baseName === "table") restore(S.deepReturn);
  for (const a of $$(".places a")) {
    const on_ = !S.loupeOpen && (S.deepOpen ? a.dataset.place === "deep" : a.dataset.place === S.baseName);
    if (on_) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  checkDialNote();
  syncDials();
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

const shownIn = (list) => $$("li:not(.over):not([hidden]) button.frame", list);
function rove(btn, key) {
  const list = btn.closest("ul");
  const btns = shownIn(list);
  const i = btns.indexOf(btn);
  let target = null;
  if (key === "ArrowRight" || key === "ArrowLeft") {
    // Beside the lead a group has two rows; left and right stay in the one they are in.
    const lane = btns.filter((b) => b.parentElement.dataset.lane === btn.parentElement.dataset.lane);
    target = lane[lane.indexOf(btn) + (key === "ArrowRight" ? 1 : -1)];
  }
  else if (key === "Home") target = btns[0];
  else if (key === "End") target = btns[btns.length - 1];
  else {
    // Up and down go to the nearest print in the next row, wherever that row is.
    const down = key === "ArrowDown";
    const me = btn.getBoundingClientRect();
    const mid = me.left + me.width / 2;
    let best = Infinity;
    for (const c of $$("ul.wall, ul.lead-frame, ul.one", btn.closest(".layer, #base")).flatMap(shownIn)) {
      const r = c.getBoundingClientRect();
      const gap = down ? r.top - me.bottom : me.top - r.bottom;
      if (c === btn || !r.width || gap < -2) continue;
      const aside = Math.max(0, r.left - mid, mid - r.right);
      const cost = gap * 4 + aside;
      if (cost < best) {
        best = cost;
        target = c;
      }
    }
  }
  if (target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function openFrame(btn) {
  const list = btn.closest("ul");
  S.loupeRow = list ? shownIn(list).map((b) => b.dataset.frame) : [btn.dataset.frame];
  S.loupeRowKey = btn.dataset.row;
  if (!S.loupeOpen) {
    S.loupeFrom = location.hash || "#/table";
    S.loupeReturn = selectorOf(btn);
    S.loupeStepped = false;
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

on("dials", () => {
  applyDimming(document);
  checkDialNote();
  syncDials();
});

$("#dial-reset").addEventListener("click", () => {
  resetDials();
  announce("Colour and light are back in the middle.");
  $("[data-dial=temperature]")?.focus({ preventScroll: true });
});
$("#light-btn").addEventListener("click", () => {
  showDials(!dialsOpen());
  if (dialsOpen()) $("[data-dial=temperature]").focus({ preventScroll: true });
});
document.addEventListener("pointerdown", (e) => {
  if (dialsOpen() && !e.target.closest("#dials, #light-btn")) showDials(false);
});

initTips($("#tip"));
initClips($("#clips-btn"));
watchWalls([$("#base"), $("#deep")]);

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
$("#q").addEventListener("input", () => {
  $("#clear").hidden = !$("#q").value;
  runSearch();
});
$("#clear").addEventListener("click", () => {
  $("#q").value = "";
  $("#clear").hidden = true;
  $("#q").focus();
  if (S.deepOpen) go(hashFor.deep(""), { replace: true });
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
  const sec = t.closest?.('[data-ledge="pinned"]');
  if (mod && e.shiftKey && sec && t.closest(".ledge-head")) {
    if (e.key.toLowerCase() === "p") {
      e.preventDefault();
      const g = S.data.rows.find((x) => x.strip.slug === sec.dataset.strip);
      if (g) tableActions.unpin(g.strip);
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
  repaintTable();
  $(`[data-ledge="pinned"][data-strip="${CSS.escape(a.slug)}"] a`, S.tableEl)?.focus();
  announce(`${a.title} moved ${dir < 0 ? "up" : "down"}.`);
}

function onEscape(e) {
  const active = document.activeElement;
  if (tipShown()) hideTip();
  if (dialsOpen()) {
    showDials(false);
    $("#light-btn").focus();
    return;
  }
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
