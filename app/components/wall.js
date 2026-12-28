import { aspectOf } from "../aspect.js";
import { frames } from "../store.js";

// A wall is a list of prints set in rows of one height each, every full row ending on the right edge.
export const GAP = 12;
const LAST_STRETCH = 1.4;
const TALL = 0.7; // phone screenshots: a row of these gets more height, or each would be a sliver
const TALL_BOOST = 1.3;

const buttonOf = (li) => li.querySelector("button.frame");
export const ratioOf = (li) => {
  const b = buttonOf(li);
  return b ? aspectOf(frames.get(b.dataset.frame) ?? { uid: b.dataset.frame, type: b.dataset.type }) : 1.33;
};
const present = (ul) => [...ul.children].filter((li) => !li.hidden);
const sum = (l) => l.reduce((a, b) => a + b, 0);

export function rowTarget(ratios) {
  const base = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--row-h")) || 204;
  const sorted = [...ratios].sort((a, b) => a - b);
  return sorted.length && sorted[Math.floor(sorted.length / 2)] < TALL ? base * TALL_BOOST : base;
}

// Splits ratios into rows of { from, to, h }: each row closes at the break nearest the target height.
export function justify(ratios, width, target, max = Infinity) {
  const rows = [];
  const height = (n, s) => (width - GAP * (n - 1)) / s;
  let from = 0;
  let s = 0;
  for (let i = 0; i < ratios.length; i++) {
    s += ratios[i];
    const n = i - from + 1;
    const h = height(n, s);
    if (h > target) continue;
    const before = n > 1 ? height(n - 1, s - ratios[i]) : Infinity;
    if (before - target < target - h && before < target * 1.25) {
      rows.push({ from, to: i, h: before });
      from = i;
      s = ratios[i];
    } else {
      rows.push({ from, to: i + 1, h });
      from = i + 1;
      s = 0;
    }
    if (rows.length === max) return rows;
  }
  if (from < ratios.length) {
    const h = height(ratios.length - from, s);
    rows.push({ from, to: ratios.length, h: h <= target * LAST_STRETCH ? h : target });
  }
  return rows;
}

function put(li, x, y, w, h) {
  li.style.left = `${x.toFixed(2)}px`;
  li.style.top = `${y.toFixed(2)}px`;
  li.style.width = `${w.toFixed(2)}px`;
  li.style.height = `${h.toFixed(2)}px`;
  li.classList.remove("over");
}

function placeRows(items, ratios, rows, x0, y0) {
  let y = y0;
  for (const r of rows) {
    let x = x0;
    for (let i = r.from; i < r.to; i++) {
      put(items[i], x, y, r.h * ratios[i], r.h);
      x += r.h * ratios[i] + GAP;
    }
    y += r.h + GAP;
  }
  return y;
}

// Items past the last row allowed stay in the document, out of sight and out of the tab order.
function rest(ul, items, shown, height) {
  items.slice(shown).forEach((li) => li.classList.add("over"));
  ul.style.height = `${Math.max(0, height).toFixed(2)}px`;
  const first = ul.querySelector('li:not(.over):not([hidden]) button.frame[tabindex="0"]');
  if (!first) items.forEach((li, i) => buttonOf(li) && (buttonOf(li).tabIndex = i === 0 ? 0 : -1));
}

export function layoutWall(ul) {
  const width = ul.clientWidth;
  if (!width) return;
  if (ul.matches(".row")) return layoutRow(ul);
  const items = present(ul);
  const ratios = items.map(ratioOf);
  const rows = justify(ratios, width, rowTarget(ratios), Number(ul.dataset.rows) || Infinity);
  const end = placeRows(items, ratios, rows, 0, 0);
  rest(ul, items, rows.at(-1)?.to ?? 0, end - GAP);
}

// ---------------------------------------------------------------- rows that go on sideways

const PEEK = 72; // how much of the next print shows at the edge, at most; never more than half of it
const peekOf = (r, h) => Math.min(PEEK, r * h * 0.45);
const box = (ul) => {
  const cs = getComputedStyle(ul);
  const [l, r, t, b] = ["Left", "Right", "Top", "Bottom"].map((k) => parseFloat(cs[`padding${k}`]) || 0);
  return { l, r, t, b, room: ul.clientWidth - l - r };
};

// Where each row was left, by the name its frames carry; a hidden row forgets its own.
const places = new Map();
const nameOf = (ul) => ul.querySelector("button.frame")?.dataset.row;
function keepPlace(ul) {
  if (!ul._kept) {
    ul._kept = true;
    ul.addEventListener("scroll", () => ul.clientWidth && places.set(nameOf(ul), ul.scrollLeft), { passive: true });
  }
  const at = places.get(nameOf(ul));
  if (at && !ul.scrollLeft) ul.scrollLeft = at;
}
export const forgetPlaces = () => places.clear();

// Lays `lanes` (lists of items, each with one height) from the left; whatever does not fit is reached by scrolling.
function layLanes(ul, lanes, b) {
  let y = b.t;
  let end = 0;
  lanes.forEach(({ items, ratios, h }, lane) => {
    let x = b.l;
    items.forEach((li, i) => {
      put(li, x, y, ratios[i] * h, h);
      li.dataset.lane = lane;
      x += ratios[i] * h + GAP;
    });
    end = Math.max(end, x - GAP);
    y += h + GAP;
  });
  ul.style.height = `${(y - GAP + b.b).toFixed(2)}px`;
  const goesOn = end > ul.clientWidth - b.r + 1;
  ul.classList.toggle("fits", !goesOn);
  ul.style.setProperty("--row-end", `${goesOn ? end + Math.max(b.r, 6) - 1 : 0}px`);
  keepPlace(ul);
}

// One row at the height a full row would have, set so that the edge cuts the next print.
export function layoutRow(ul) {
  const items = present(ul);
  if (!items.length || !ul.clientWidth) return;
  const b = box(ul);
  const ratios = items.map(ratioOf);
  const target = rowTarget(ratios);
  const full = justify(ratios, b.room, target, 1)[0];
  let h = full.h;
  if (full.to < items.length) {
    let best = Infinity;
    for (let n = 1; n < items.length; n++) {
      const s = sum(ratios.slice(0, n));
      const fit = (b.room + b.r - GAP * n - peekOf(ratios[n], full.h)) / s;
      if (Math.abs(fit - target) < best) [best, h] = [Math.abs(fit - target), fit];
    }
  }
  layLanes(ul, [{ items, ratios, h }], b);
}

// Prints go to whichever of two rows is shorter, so scrolling keeps the group's order from left to right.
function twoLanes(ratios) {
  const lanes = [[], []];
  const w = [0, 0];
  ratios.forEach((r, i) => {
    const k = w[1] < w[0] ? 1 : 0;
    lanes[k].push(i);
    w[k] += r;
  });
  return lanes;
}

const OPEN_MAX = 460;
// The top of the Table: the lead with Fresh beside it, or below it in a narrow window. Its height comes from the window and the
// lead alone, so a new keep moves nothing but Fresh, which goes on sideways (LS-03, DR-19).
export function layoutOpening(sec) {
  const W = sec.clientWidth;
  if (!W) return;
  const lead = sec.querySelector(".lead-frame > li");
  const fresh = sec.querySelector('[data-ledge="fresh"] ul.wall');
  const la = lead?.querySelector("button.frame") ? ratioOf(lead) : Number(lead?.dataset.ar) || 1.33;
  const wide = W >= 700;
  const cap = Math.min(innerHeight * (wide ? 0.5 : 0.46), OPEN_MAX);
  const stack = !wide && la >= 0.9;
  const H = stack ? Math.min(cap, W / la) : Math.min(cap * 0.86, (W * 0.5) / la);
  const lw = H * la;
  sec.dataset.mode = stack ? "stack" : "beside";
  sec.style.setProperty("--lead-w", `${lw.toFixed(2)}px`);
  sec.style.gridTemplateColumns = stack ? "" : `${lw}px minmax(0, 1fr)`;
  if (lead) {
    put(lead, 0, 0, lw, H);
    lead.parentElement.style.height = `${H.toFixed(2)}px`;
  }
  if (!fresh) return;
  if (stack) return layoutRow(fresh);
  const items = present(fresh);
  const ratios = items.map(ratioOf);
  const lanes = items.length > 3 ? twoLanes(ratios) : [items.map((_, i) => i)];
  const h = (H - GAP * (lanes.length - 1)) / lanes.length;
  layLanes(fresh, lanes.map((l) => ({ items: l.map((i) => items[i]), ratios: l.map((i) => ratios[i]), h })), box(fresh));
}

const signature = (el) => `${el.clientWidth}|${[...el.querySelectorAll("li")].filter((li) => !li.hidden).length}`;
export function layoutWalls(root = document, force = false) {
  for (const ul of root.querySelectorAll("ul.wall.row")) if (ul.clientWidth && ul._kept) keepPlace(ul);
  for (const el of root.querySelectorAll(".opening, ul.wall")) {
    if (el.matches("ul.wall") && el.closest(".opening")) continue;
    if (!el.clientWidth) continue;
    const s = signature(el);
    if (!force && el._laid === s) continue;
    if (el.matches(".opening")) layoutOpening(el);
    else layoutWall(el);
    el._laid = signature(el);
  }
}

// Walls lay themselves out: when one appears, when its list changes, and when the layer changes width.
export function watchWalls(layers) {
  const ro = new ResizeObserver(() => layoutWalls());
  const mo = new MutationObserver(() => layoutWalls());
  for (const l of layers) {
    ro.observe(l);
    mo.observe(l, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  }
}

// A ratio learned late may only move what is still below the fold; anything on screen keeps its place until the next visit (LS-03).
const late = new Set();
export function learned(btn) {
  const wall = btn.closest(".opening") ?? btn.closest("ul.wall");
  const layer = btn.closest(".scroll, .layer");
  if (!wall || !layer) return;
  if (btn.closest("li").getBoundingClientRect().top < layer.getBoundingClientRect().bottom) return;
  if (!late.size) {
    setTimeout(() => {
      for (const w of late) if (w.isConnected) w.matches(".opening") ? layoutOpening(w) : layoutWall(w);
      late.clear();
    }, 120);
  }
  late.add(wall);
}
