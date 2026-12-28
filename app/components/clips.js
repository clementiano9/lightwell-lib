// Clips on a wall: a few at a time, in view, silent, and never behind something else. The rules are in UX-DESIGN-SYSTEM.md, M8.
import { h } from "../dom.js";
import { frames, local, on } from "../store.js";

const START_AT = 0.6;
const KEEP_AT = 0.25;
const LONG_S = 30;
const LOOK_S = 12;
const GIVE_UP_MS = 4000;
const UNLOAD_MS = 30_000;
const IDLE_MS = 120_000;

export const reduced = () => document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;

// Asking for motion while motion is reduced is its own choice, so it is remembered on its own.
const key = () => (reduced() ? "clips-reduced" : "clips");
export const clipsPlay = () => local.get(key(), reduced() ? "still" : "play") === "play";
export function setClips(play) {
  local.set(key(), play ? "play" : "still");
  memory[key()] = play;
  tick();
  paint();
}
const memory = {}; // the choice still holds for this visit when storage is off
const playing = () => memory[key()] ?? clipsPlay();
export { playing as clipsOn };

// Where each clip is, so the image page goes on from the same moment. Clips that failed are not tried again this visit.
export const clipTime = new Map();
export const clipBad = new Set();
export const playable = (f) => f?.type === "video" && f.state !== "latent" && Boolean(f.urls?.full ?? f.urls?.original);
export const clipSrc = (f) => f.urls.full ?? f.urls.original;
// The still is the picture at one second, so motion begins where the still is.
export const clipStart = (v) => (v.duration > 2 ? 1 : 0);

const seen = new Map(); // button -> share in view
const slots = new Set();
const timers = new WeakMap(); // button -> { giveUp, unload }
let hover = null;
let idle = false;
let idleTimer = 0;
let toggle = null;

const cap = () => (innerWidth < 760 ? 2 : 4);
function topLayer() {
  for (const id of ["loupe", "deep"]) {
    const l = document.getElementById(id);
    if (l && !l.hidden) return id === "loupe" ? null : l;
  }
  return document.getElementById("base");
}

const clock = (b) => {
  if (!timers.has(b)) timers.set(b, { giveUp: 0, unload: 0 });
  return timers.get(b);
};

function unload(b) {
  const v = b.querySelector("video");
  if (!v) return;
  v.pause();
  v.removeAttribute("src");
  v.load();
  v.remove();
}

function stop(b) {
  slots.delete(b);
  clearTimeout(clock(b).giveUp);
  b.classList.remove("is-playing");
  if (!b.querySelector("video")) return;
  b.querySelector("video").pause();
  // Half a minute without playing and the file is let go of; the place in the clip is remembered.
  clearTimeout(clock(b).unload);
  clock(b).unload = setTimeout(() => !slots.has(b) && unload(b), UNLOAD_MS);
}

function start(b) {
  const f = frames.get(b.dataset.frame);
  slots.add(b);
  clearTimeout(clock(b).unload);
  let v = b.querySelector("video");
  if (!v) {
    v = h("video", { muted: true, loop: true, playsinline: true, disablepictureinpicture: true, preload: "none", tabindex: "-1", "aria-hidden": "true" });
    v.muted = true;
    v.addEventListener("loadedmetadata", () => {
      v.currentTime = clipTime.get(f.uid) ?? clipStart(v);
    });
    v.addEventListener("timeupdate", () => {
      if (v.paused) return;
      if (v.duration > LONG_S && v.currentTime > 1 + LOOK_S) v.currentTime = 1;
      clipTime.set(f.uid, v.currentTime);
    });
    v.addEventListener("playing", () => {
      clearTimeout(clock(b).giveUp);
      if (slots.has(b)) b.classList.add("is-playing");
    });
    v.addEventListener("error", () => {
      if (!v.getAttribute("src")) return;
      clipBad.add(f.uid);
      stop(b);
      tick();
    });
    v.src = clipSrc(f);
    b.querySelector("img")?.after(v);
  } else if (clipTime.has(f.uid) && Math.abs(v.currentTime - clipTime.get(f.uid)) > 0.3) v.currentTime = clipTime.get(f.uid);
  // A clip that cannot start gives its place to the next one and tries again after it has left the view.
  clock(b).giveUp = setTimeout(() => {
    b.dataset.slow = "";
    stop(b);
    unload(b);
    tick();
  }, GIVE_UP_MS);
  v.play().catch(() => {});
}

function tick() {
  const layer = topLayer();
  const live = layer && playing() && !idle && document.visibilityState === "visible";
  const can = live ? [...seen].filter(([b, r]) => r >= KEEP_AT && layer.contains(b) && b.dataset.slow === undefined && !b.classList.contains("dim") && !clipBad.has(b.dataset.frame)) : [];
  const order = (l) => l.sort(([a], [b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map(([b]) => b);
  let want = [...order(can.filter(([b]) => slots.has(b))), ...order(can.filter(([b, r]) => !slots.has(b) && r >= START_AT))];
  if (hover && can.some(([b]) => b === hover)) want = [hover, ...want.filter((b) => b !== hover)];
  want = new Set(want.slice(0, cap()));
  for (const b of [...slots]) if (!want.has(b)) stop(b);
  for (const b of want) if (!slots.has(b)) start(b);
}

const io = new IntersectionObserver(
  (entries) => {
    for (const { target: b, intersectionRatio: r } of entries) {
      if (!b.isConnected) {
        io.unobserve(b);
        seen.delete(b);
        stop(b);
        unload(b);
        continue;
      }
      seen.set(b, r);
      if (r < KEEP_AT) delete b.dataset.slow;
    }
    tick();
    paint();
  },
  { threshold: [0, KEEP_AT, START_AT, 1] },
);

export function watchClip(b) {
  io.observe(b);
}

function paint() {
  if (!toggle) return;
  const layer = topLayer();
  const any = Boolean(layer) && [...layer.querySelectorAll("button.frame[data-clip]")].some((b) => !b.closest("[hidden], .over") && !clipBad.has(b.dataset.frame));
  toggle.hidden = !any;
  toggle.querySelector("use").setAttribute("href", playing() ? "#i-pause" : "#i-play");
  toggle.setAttribute("aria-label", playing() ? "Hold clips still" : "Play clips");
}
export const clipsChanged = () => {
  tick();
  paint();
};

function point(e) {
  const b = e.target.closest?.("button.frame[data-clip]") ?? null;
  if (b === hover) return;
  hover = b;
  tick();
}

function wake() {
  clearTimeout(idleTimer);
  if (idle) {
    idle = false;
    tick();
  }
  idleTimer = setTimeout(() => {
    idle = true;
    tick();
  }, IDLE_MS);
}

export function initClips(button) {
  toggle = button;
  toggle.addEventListener("click", () => setClips(!playing()));
  document.addEventListener("pointerover", point);
  document.addEventListener("focusin", point);
  document.addEventListener("visibilitychange", tick);
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", clipsChanged);
  on("dials", tick);
  on("motion", clipsChanged);
  addEventListener("resize", tick);
  for (const e of ["pointermove", "pointerdown", "keydown", "wheel", "scroll"]) document.addEventListener(e, wake, { passive: true, capture: true });
  wake();
  paint();
}
