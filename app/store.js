// In-memory state plus the few per-viewer conveniences that live in localStorage (every access is guarded).
export const frames = new Map();
export const bus = new EventTarget();

export function remember(f) {
  if (f?.uid) frames.set(f.uid, f);
  return f;
}

// A PATCH answers with the whole frame but leaves empty lists out, so an omitted list means it is now empty.
const LISTS = ["strips", "tags", "tags_owner", "tags_removed", "mood", "palette"];
export function applyAnswer(f, next) {
  Object.assign(f, next);
  for (const k of LISTS) if (!(k in next)) f[k] = [];
  for (const k of ["mood_by", "palette_by", "cloud_by", "for", "note"]) if (!(k in next)) delete f[k];
  return f;
}

export function emit(type, detail) {
  bus.dispatchEvent(new CustomEvent(type, { detail }));
}

export const on = (type, fn) => {
  const h = (e) => fn(e.detail);
  bus.addEventListener(type, h);
  return () => bus.removeEventListener(type, h);
};

export const local = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(`lw-${key}`);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`lw-${key}`, JSON.stringify(value));
    } catch {
      /* private window or storage off: the app works without it */
    }
  },
};

// 0 is the cool and dusk end, 1 the warm and noon end, 0.5 is off.
export const dials = { temperature: 0.5, brightness: 0.5 };

const DEAD_ZONE = 0.05;
export const dialsOn = () => Math.abs(dials.temperature - 0.5) > DEAD_ZONE || Math.abs(dials.brightness - 0.5) > DEAD_ZONE;

function outside(value, dial) {
  const d = dial - 0.5;
  if (Math.abs(d) <= DEAD_ZONE || typeof value !== "number") return false;
  return Math.abs(value - (0.5 + d * 0.9)) > 0.45 - Math.abs(d) * 0.2;
}

// A frame is dimmed when a dial is turned and its light reads outside that range. Frames without light data are never dimmed.
export function dimmed(f) {
  const light = f?.light;
  if (!light || typeof light !== "object") return false;
  return outside(light.temperature, dials.temperature) || outside(light.brightness, dials.brightness);
}
