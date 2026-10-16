import { get, pages, qs } from "../api.js";
import { probe } from "../aspect.js";
import { frameItem, noteFinishes, refinish } from "../components/frame.js";
import { h, icon } from "../dom.js";
import { isFresh, shortDate, sourceHost } from "../fmt.js";
import { emit, local, remember } from "../store.js";

const WEEK = 7 * 86_400_000;
const FRESH_MAX = 24;
const FACE_MAX = 18;
const PUTBACK_MS = 60 * 86_400_000;
export const TABLE_PINS = 7;

const seenSet = () => local.get("seen", {});

export function markSeen(uid) {
  const s = seenSet();
  if (s[uid]) return;
  s[uid] = Date.now();
  const keys = Object.keys(s);
  if (keys.length > 3000) for (const k of keys.sort((a, b) => s[a] - s[b]).slice(0, keys.length - 2500)) delete s[k];
  local.set("seen", s);
}

const putBackIds = () => {
  const all = local.get("putback", {});
  const now = Date.now();
  return new Set(Object.keys(all).filter((k) => now - all[k] < PUTBACK_MS));
};

const sweepDoneThisWeek = () => {
  const at = local.get("sweep-done", 0);
  return Date.now() - at < 6 * 86_400_000;
};

async function groupFace(strip) {
  const members = await pages("/api/clips", { strip: strip.slug }, 300);
  members.sort((a, b) => (a.captured_at < b.captured_at ? -1 : a.captured_at > b.captured_at ? 1 : 0));
  const freq = new Map();
  for (const f of members) for (const t of f.tags ?? []) freq.set(t, (freq.get(t) ?? 0) + 1);
  const tags = [...freq].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([t]) => t);
  members.forEach(remember);
  return { strip, members, tags };
}

// Before anything is pinned the two largest groups lie on the table as rows with a quiet way to pin them. Composed once per visit.
async function offerGroups(candidates, shown) {
  const sized = await Promise.all(candidates.map(groupFace));
  return sized
    .map((g) => ({ ...g, face: g.members.filter((f) => !shown.has(f.uid)).slice(0, FACE_MAX) }))
    .filter((g) => g.face.length)
    .sort((a, b) => b.members.length - a.members.length || (a.strip.slug < b.strip.slug ? -1 : 1))
    .slice(0, 2);
}

// One visit's Table: composed once, then left alone (LS-02, LS-03).
export async function composeTable() {
  const [recent, strips, shelf, sweep, deep] = await Promise.all([
    get(`/api/clips${qs({ limit: 100 })}`),
    get("/api/strips"),
    get("/api/shelf").catch(() => null),
    get("/api/sweep").catch(() => ({ items: [] })),
    get(`/api/clips${qs({ ledge: "deep", limit: 2 })}`),
  ]);
  recent.items.forEach(remember);
  const total = recent.next ? 2 : recent.items.length;
  const pinned = strips.items.filter((s) => s.pinned).sort((a, b) => a.order - b.order).slice(0, TABLE_PINS);
  const faces = await Promise.all(pinned.map(groupFace));

  let lead = null;
  let leadLabel = "from the shelf";
  const hiding = putBackIds();
  let putBack = false;
  if (total === 1) {
    lead = recent.items[0];
    leadLabel = "the first one";
  } else if (total > 1) {
    if (shelf) remember(shelf);
    if (shelf && hiding.has(shelf.uid)) {
      lead = shelf;
      putBack = true;
    } else if (shelf) lead = shelf;
    else {
      lead = recent.items.find((f) => f.state === "fixed") ?? null;
      leadLabel = "just developed";
    }
  }

  const prevSeen = seenSet();
  const now = Date.now();
  const fresh = recent.items
    .filter((f) => f.uid !== lead?.uid)
    .filter((f) => now - Date.parse(f.captured_at) < WEEK && !prevSeen[f.uid] && !(f.seen?.opened > 0))
    .slice(0, FRESH_MAX);
  const shown = new Set(fresh.map((f) => f.uid));
  if (lead) shown.add(lead.uid);
  const rows = faces.map((g) => ({ ...g, face: g.members.filter((f) => !shown.has(f.uid)).slice(0, FACE_MAX) }));
  const declined = new Set(local.get("declined-groups", []));
  const offered = total > 1 && !pinned.length ? await offerGroups(strips.items.filter((s) => !s.pinned && !declined.has(s.slug)), shown) : [];

  const visible = [lead, ...fresh, ...rows.flatMap((r) => r.face), ...offered.flatMap((r) => r.face)].filter(Boolean);
  noteFinishes(visible);
  // Only what shows without scrolling sideways is waited for; the rest settles as its pictures load.
  await probe([lead, ...fresh.slice(0, 10), ...rows.flatMap((r) => r.face.slice(0, 8)), ...offered.flatMap((r) => r.face.slice(0, 8))].filter(Boolean), 300);

  return {
    known: new Set([...recent.items.map((f) => f.uid), ...faces.flatMap((g) => g.members.map((m) => m.uid)), ...offered.flatMap((g) => g.members.map((m) => m.uid))]),
    total,
    lead,
    leadLabel,
    putBack,
    fresh,
    rows,
    offered,
    hasMore: Boolean(recent.next) || recent.items.length > fresh.length + (lead ? 1 : 0),
    dials: deep.items.length >= 2,
    sweepLaid: (sweep.items?.length ?? 0) > 0 && !sweepDoneThisWeek(),
    lastVisit: local.get("last-visit", null),
  };
}

// ---------------------------------------------------------------- render

const swatch = (hex) => h("span", { class: "sw", role: "img", "aria-label": `colour ${hex.replace("#", "")}`, title: hex.replace("#", ""), style: { background: hex } });

export function palette(f) {
  return h("span", { class: "pal" }, (f.palette ?? []).slice(0, 5).map(swatch));
}

function leadSection(data, actions) {
  const { lead, leadLabel, putBack } = data;
  const sec = h("section", { class: "lead", dataset: { shelf: "" }, "aria-labelledby": "lead-h" });
  sec.append(h("h2", { class: "label", id: "lead-h" }, leadLabel));
  const grid = h("div", { class: "lead-grid" });
  const frameBox = h("ul", { class: "lead-frame", role: "list", "aria-label": leadLabel });
  if (putBack) {
    frameBox.append(h("li", {}, h("div", { class: "lead-slot", style: { "--ar": 1.5 } })));
    grid.append(frameBox, h("div", { class: "lead-words" }, h("p", { class: "note", dataset: { note: "" } }, "Put back. Another one next time.")));
    sec.append(grid);
    return sec;
  }
  frameBox.append(frameItem(lead, { row: "lead" }));
  const words = h("div", { class: "lead-words" });
  if (data.total === 1 && isFresh(lead)) {
    words.append(h("p", { class: "note", dataset: { note: "" } }, "The first one is in. It will have its colour by the time I look again."));
  } else {
    if (lead.note) words.append(h("p", { class: "note", dataset: { note: "" } }, lead.note));
    const moment = lead.source?.context || (sourceHost(lead) ? `from ${sourceHost(lead)}` : "");
    words.append(h("p", { class: "meta lead-source" }, [moment, shortDate(lead.captured_at)].filter(Boolean).join(" · ")));
    if (lead.state === "fixed") {
      if (lead.palette?.length) words.append(palette(lead));
      if (lead.mood?.length) words.append(h("p", { class: "meta" }, lead.mood.join(" · ")));
    }
    words.append(
      h("p", { class: "lead-actions" }, [
        h("button", { type: "button", class: "link", onclick: () => actions.open(lead.uid) }, "open"),
        data.total > 1 ? h("button", { type: "button", class: "link", dataset: { act: "putback" }, onclick: () => actions.putBack(lead) }, "put back") : null,
      ]),
    );
  }
  grid.append(frameBox, words);
  sec.append(grid);
  return sec;
}

function lastVisitWord(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "earlier today";
  if (days === 1) return "yesterday";
  if (days < 7) return d.toLocaleDateString("en-GB", { weekday: "long" });
  return shortDate(iso);
}

function freshSection(data) {
  const sec = h("section", { class: "ledge", dataset: { ledge: "fresh" }, "aria-labelledby": "h-fresh" });
  const head = h("div", { class: "ledge-head" }, h("h2", { class: "ledge-name", id: "h-fresh" }, "fresh"));
  const developed = data.fresh.some((f) => f.state === "fixed");
  const since = developed ? lastVisitWord(data.lastVisit) : null;
  if (since) head.append(h("div", { class: "fixer", dataset: { fixer: "" } }, h("span", {}, `developed since ${since}`)));
  const row = h("ul", { class: "row", role: "list", "aria-label": "Fresh, kept since my last visit" }, data.fresh.map((f) => frameItem(f, { row: "fresh" })));
  if (data.hasMore) row.append(h("li", { class: "row-end" }, h("a", { href: "#/deep" }, "earlier ones are in Deep")));
  sec.append(head, row);
  return sec;
}

export function groupSection(g, actions, index) {
  const { strip, face, tags } = g;
  const id = `h-${strip.slug}`;
  const sec = h("section", { class: "ledge", dataset: { ledge: "pinned", strip: strip.slug }, "aria-labelledby": id });
  const why = strip.fixer || null;
  const fixer = h("div", { class: "fixer", dataset: { fixer: "" } }, [
    why ? h("span", { class: "why", dataset: { why: "" } }, why) : null,
    tags.length ? h("span", { class: "tags-line" }, tags.join(" · ")) : null,
    h("button", { type: "button", class: "link", dataset: { act: "rename" }, "aria-label": `rename ${strip.title}`, onclick: (e) => actions.rename(strip, sec, e.currentTarget) }, "rename"),
    h("button", { type: "button", class: "link", dataset: { act: "regroup" }, "aria-label": `regroup ${strip.title}`, onclick: () => actions.regroup(strip) }, "regroup"),
    h("button", { type: "button", class: "link", dataset: { act: "unpin" }, "aria-label": `unpin ${strip.title}`, onclick: () => actions.unpin(strip, sec) }, "unpin"),
  ]);
  const name = h("h2", { class: "ledge-name", id, dataset: { order: index } }, h("a", { href: `#/group/${encodeURIComponent(strip.slug)}`, class: "ledge-link" }, strip.title));
  sec.append(h("div", { class: "ledge-head", dataset: { head: "" } }, [name, fixer]));
  if (face.length) {
    sec.append(h("ul", { class: "row", role: "list", "aria-label": `${strip.title}, pinned group` }, face.map((f) => frameItem(f, { row: strip.slug }))));
  } else {
    sec.append(h("p", { class: "note empty-row" }, "Empty for now. Things will settle here."));
  }
  return sec;
}

export const quietNote = () => h("p", { class: "note quiet-note" }, "Everything I've kept is in Deep. When a group feels like mine, I pin it here.");

function offeredSection(g, actions) {
  const { strip, face, tags } = g;
  const id = `h-${strip.slug}`;
  const sec = h("section", { class: "ledge", dataset: { ledge: "offered", strip: strip.slug }, "aria-labelledby": id });
  const why = strip.fixer || null;
  const name = h("h2", { class: "ledge-name", id }, h("a", { href: `#/group/${encodeURIComponent(strip.slug)}`, class: "ledge-link" }, strip.title));
  const pin = h("button", { type: "button", class: "link", dataset: { act: "pin" }, "aria-label": `pin ${strip.title} to the table`, onclick: () => actions.pin(strip, sec) }, "pin to the table");
  const fixer = h("div", { class: "fixer", dataset: { fixer: "" } }, [
    why ? h("span", { class: "why", dataset: { why: "" } }, why) : null,
    tags.length ? h("span", { class: "tags-line" }, tags.join(" · ")) : null,
  ]);
  sec.append(
    h("div", { class: "ledge-head", dataset: { head: "" } }, [name, pin, why || tags.length ? fixer : null]),
    h("ul", { class: "row", role: "list", "aria-label": `${strip.title}, a group not on the table` }, face.map((f) => frameItem(f, { row: strip.slug }))),
  );
  return sec;
}

function handle(data) {
  const label = `Deep, everything I have kept${data.sweepLaid ? ", this week's sweep is laid out" : ""}`;
  return h("div", { class: "handle", dataset: { ledge: "deep" } }, [
    h("a", { href: "#/deep", class: "handle-deep", "aria-label": label, dataset: { handle: "" } }, [
      icon("drawer"),
      h("span", {}, "deep"),
      data.sweepLaid ? h("span", { class: "handle-sweep" }, "· this week's sweep is laid out") : null,
    ]),
    h("a", { href: "#/sheets", class: "handle-sheets" }, [icon("sheet"), h("span", {}, "sheets")]),
  ]);
}

function emptyTable() {
  return h("section", { class: "empty-table", dataset: { empty: "" }, "aria-label": "Nothing kept yet" }, [
    h("p", { class: "display" }, "Nothing on the glass yet."),
    h("p", { class: "note" }, "The next thing I like, I keep, and it waits for me here."),
    h("ul", { class: "ways", role: "list" }, [
      h("li", {}, [h("span", { class: "way-key" }, "⌃⌘K"), " anywhere on this Mac"]),
      h("li", {}, "the Lightwell button in Chrome"),
      h("li", {}, [h("span", { class: "way-key" }, "taste add <link or file>"), " in a terminal"]),
    ]),
    h("p", {}, h("button", {
      type: "button",
      class: "link",
      onclick: (e) => {
        const btn = e.currentTarget;
        const note = btn.parentElement.nextElementSibling;
        note.hidden = !note.hidden;
        btn.setAttribute("aria-expanded", String(!note.hidden));
      },
      "aria-expanded": "false",
    }, "bring in a folder I already keep")),
    h("p", { class: "meta", hidden: true }, "In a terminal: taste import <folder> --from folder. The originals stay where they are."),
  ]);
}

export function renderTable(data, actions) {
  const root = h("div", { class: "view table-view", dataset: { view: "table" } });
  root.append(h("h1", { class: "vh" }, "The table"));
  if (data.total === 0) {
    root.append(emptyTable());
    return root;
  }
  if (data.lead) root.append(leadSection(data, actions));
  if (data.fresh.length) root.append(freshSection(data));
  data.rows.forEach((g, i) => root.append(groupSection(g, actions, i)));
  (data.offered ?? []).forEach((g) => root.append(offeredSection(g, actions)));
  if (!data.rows.length && data.total > 1) root.append(quietNote());
  if (data.total > 1) root.append(handle(data));
  return root;
}

// ---------------------------------------------------------------- behaviour

// Seen = visible in the Fresh row for two seconds while the window is in front (FR-03).
export function watchSeen(root, scroller) {
  const timers = new Map();
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const uid = e.target.dataset.frame;
        if (e.isIntersecting && e.intersectionRatio >= 0.6) {
          if (!timers.has(uid)) timers.set(uid, setTimeout(() => {
            timers.delete(uid);
            if (document.visibilityState === "visible" && document.hasFocus()) markSeen(uid);
          }, 2000));
        } else {
          clearTimeout(timers.get(uid));
          timers.delete(uid);
        }
      }
    },
    { root: scroller, threshold: [0, 0.6] },
  );
  for (const b of root.querySelectorAll('[data-ledge="fresh"] button.frame')) io.observe(b);
  return () => {
    io.disconnect();
    for (const t of timers.values()) clearTimeout(t);
  };
}

// Finish changes in place: poll only while something visible is still developing.
export function watchFinish(root, signalDead) {
  let stop = false;
  const tick = async () => {
    if (stop || signalDead()) return;
    const pending = [...root.querySelectorAll('button.frame[data-state="latent"], button.frame[data-state="developing"]')];
    if (pending.length && document.visibilityState === "visible") {
      try {
        const r = await get(`/api/clips${qs({ ledge: "fresh", limit: 60 })}`);
        const live = new Map(r.items.map((f) => [f.uid, f]));
        for (const btn of pending) {
          const f = live.get(btn.dataset.frame) ?? (await get(`/api/clips/${encodeURIComponent(btn.dataset.frame)}`).catch(() => null));
          if (f) refinish(btn, f);
        }
        emit("finish", {});
      } catch {
        /* the daemon may be restarting; try again next time */
      }
    }
    setTimeout(tick, 3000);
  };
  setTimeout(tick, 3000);
  return () => {
    stop = true;
  };
}

