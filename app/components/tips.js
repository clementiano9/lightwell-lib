// One tip for the whole app: the name of an icon, a hex, a reason. After a moment on hover, at once on keyboard focus.
// `data-tip` is the text; an icon button without one shows its accessible name. `data-tip-click` also shows it on click.
const WAIT = 300;
const TIPPED = "[data-tip], .ib";
let owner = null;
let timer = 0;
let el = null;

export function hideTip() {
  clearTimeout(timer);
  owner = null;
  if (el) el.hidden = true;
}
export const tipShown = () => Boolean(el && !el.hidden);

function place(target) {
  const r = target.getBoundingClientRect();
  const x = target.matches(".frame, [data-tip-click]") ? r.left : r.left + r.width / 2 - el.offsetWidth / 2;
  el.style.left = `${Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, x))}px`;
  el.style.top = `${r.bottom + 6 + el.offsetHeight > innerHeight - 8 ? r.top - el.offsetHeight - 6 : r.bottom + 6}px`;
}

function show(target, wait = 0) {
  clearTimeout(timer);
  const run = () => {
    const text = target.dataset.tip || target.getAttribute("aria-label");
    if (!text || !target.isConnected || (wait && !target.matches(":hover"))) return;
    owner = target;
    el.textContent = text;
    el.hidden = false;
    place(target);
  };
  if (wait) timer = setTimeout(run, wait);
  else run();
}

export function initTips(node) {
  el = node;
  const near = (e) => e.target.closest?.(TIPPED);
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const t = near(e);
    if (t === owner && t) return;
    hideTip();
    if (t) show(t, WAIT);
  });
  document.addEventListener("focusin", (e) => {
    const t = near(e);
    hideTip();
    if (t?.matches(":focus-visible")) show(t);
  });
  document.addEventListener("focusout", hideTip);
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-tip-click]");
    hideTip();
    if (t) show(t);
  });
  document.addEventListener("scroll", () => tipShown() && hideTip(), { capture: true, passive: true });
}
