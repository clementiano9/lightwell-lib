import { get, pages, qs } from "../api.js";
import { aspectOf, probe } from "../aspect.js";
import { frameItem, noteFinishes, refinish } from "../components/frame.js";
import { h, icon, iconButton } from "../dom.js";
import { contextOf, isFresh, sourceHost } from "../fmt.js";
import { emit, local, remember } from "../store.js";

const WEEK = 7 * 86_400_000;
const FRESH_MAX = 24;
const FACE_MAX = 24;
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

// Before anything is pinned the two largest groups lie on the table with their pin in view. Composed once per visit.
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
  // Ratios decide the rows, so everything near the top is measured before it is laid out.
  await probe([lead, ...fresh, ...rows.flatMap((r) => r.face), ...offered.flatMap((r) => r.face)].filter(Boolean), 300);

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

// The owner's words when there are any, then the moment it was kept, and otherwise nothing.
function caption(data) {
  const { lead } = data;
  if (data.total === 1 && isFresh(lead)) return h("p", { class: "note", dataset: { note: "" } }, "The first one is in.");
  const { text } = contextOf(lead);
  return [
    lead.note ? h("p", { class: "note", dataset: { note: "" }, title: lead.note.length > 140 ? lead.note : null }, lead.note) : null,
    text ? h("p", { class: `${lead.note ? "meta" : "label"} lead-source`, dataset: { moment: "" } }, text) : null,
  ];
}

function leadSection(data, actions) {
  const { lead, leadLabel, putBack } = data;
  const sec = h("section", { class: "lead", dataset: { shelf: "" }, "aria-labelledby": "lead-h" });
  const head = h("div", { class: "lead-head" }, [h("h2", { class: "vh", id: "lead-h" }, leadLabel), ...(putBack ? [] : [caption(data)].flat())]);
  const list = h("ul", { class: "lead-frame", role: "list", "aria-label": leadLabel });
  if (putBack) list.append(h("li", { class: "frame-item", dataset: { ar: aspectOf(lead) } }, h("div", { class: "lead-slot note", dataset: { note: "" } }, "Another one next time.")));
  else {
    const li = frameItem(lead, { row: "lead" });
    if (data.total > 1) li.append(iconButton("drawer", "Put back", () => actions.putBack(lead), { class: "s on-print putback", dataset: { act: "putback" } }));
    list.append(li);
  }
  sec.append(head, list);
  return sec;
}

function freshSection(data) {
  return h("section", { class: "ledge", dataset: { ledge: "fresh" }, "aria-labelledby": "h-fresh" }, [
    h("div", { class: "ledge-head" }, h("h2", { class: "ledge-name", id: "h-fresh" }, "fresh")),
    h("ul", { class: "wall row", role: "list", "aria-label": "Fresh, kept since my last visit" }, data.fresh.map((f) => frameItem(f, { row: "fresh" }))),
  ]);
}

// The name becomes a field where it stands, as on the group page: Enter or leaving it saves, Esc puts the old name back.
function renameInPlace(strip, name, pencil, actions) {
  const input = h("input", { class: "rename", type: "text", value: strip.title, "aria-label": "Group name", maxlength: "80" });
  let closed = false;
  const close = (back) => {
    closed = true;
    name.hidden = false;
    pencil.hidden = false;
    if (back) pencil.focus({ preventScroll: true });
    input.remove();
  };
  const save = async (back) => {
    if (closed) return;
    closed = true;
    const title = input.value.trim();
    if (title && title !== strip.title && !(await actions.rename(strip, title))) {
      closed = false;
      if (back) input.focus();
      return;
    }
    close(back && document.activeElement === input);
  };
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Enter") save(true);
    else close(true);
  });
  input.addEventListener("blur", () => save(false));
  name.hidden = true;
  pencil.hidden = true;
  name.after(input);
  input.focus();
  input.select();
}

// A group is its name, one row that scrolls sideways, a pin and a pencil, both always in view. Why it exists shows on hover and focus; taking images out happens in the group.
function groupSection(g, actions, pinned) {
  const { strip, face } = g;
  const id = `h-${strip.slug}`;
  const sec = h("section", { class: "ledge", dataset: { ledge: pinned ? "pinned" : "offered", strip: strip.slug }, "aria-labelledby": id });
  const name = h("h2", { class: "ledge-name", id }, h("a", { href: `#/group/${encodeURIComponent(strip.slug)}`, class: "ledge-link" }, strip.title));
  const pencil = iconButton("pencil", `Rename ${strip.title}`, () => renameInPlace(strip, name, pencil, actions), { dataset: { act: "rename", tip: "Rename" } });
  sec.append(
    h("div", { class: "ledge-head", dataset: { head: "" } }, [
      name,
      iconButton("pin", pinned ? `Unpin ${strip.title}` : `Pin ${strip.title} to the table`, () => (pinned ? actions.unpin(strip) : actions.pin(strip)), {
        "aria-pressed": String(pinned),
        dataset: { act: pinned ? "unpin" : "pin", tip: pinned ? "Unpin" : "Pin to the table" },
      }),
      pencil,
      strip.fixer ? h("span", { class: "why quiet-until", dataset: { fixer: "", why: "" } }, strip.fixer) : null,
    ]),
    face.length
      ? h("ul", { class: "wall row", role: "list", "aria-label": `${strip.title}, ${pinned ? "pinned group" : "a group not on the table"}` }, face.map((f) => frameItem(f, { row: strip.slug })))
      : h("p", { class: "note empty-row" }, "Empty for now."),
  );
  return sec;
}

function emptyTable() {
  return h("section", { class: "empty-table", dataset: { empty: "" }, "aria-label": "Nothing kept yet" }, [
    h("p", { class: "display" }, "Nothing on the glass yet."),
    h("p", { class: "note" }, ["⌃⌘K keeps part of the screen. Or drop a file here."]),
    h("p", {}, h("a", { href: "#/setup/bring-in", class: "word", dataset: { act: "bring-in" } }, "bring in a folder")),
  ]);
}

export function renderTable(data, actions) {
  const root = h("div", { class: "view table-view", dataset: { view: "table" } });
  root.append(h("h1", { class: "vh" }, "The table"));
  if (data.total === 0) {
    root.append(emptyTable());
    return root;
  }
  const groups = [...data.rows.map((g) => groupSection(g, actions, true)), ...(data.offered ?? []).map((g) => groupSection(g, actions, false))];
  if (data.lead) {
    root.append(h("div", { class: "opening" }, [leadSection(data, actions), data.fresh.length ? freshSection(data) : null]));
  } else if (data.fresh.length) root.append(freshSection(data));
  root.append(...groups);
  if (data.sweepLaid) root.append(h("p", { class: "table-foot" }, h("a", { class: "word", href: "#/sweep", dataset: { act: "sweep" } }, [icon("sweep"), "this week's sweep"])));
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

