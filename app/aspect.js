// Frames carry no pixel size, so the ratio comes from the thumbnail the first time it loads and is remembered.
import { local } from "./store.js";

const memo = new Map(Object.entries(local.get("aspect", {})));
let dirty = false;
let saveTimer = 0;

const DEFAULT = { screenshot: 0.75, page: 1.33, video: 1.78, image: 1.33, text: 1.35, prompt: 1.35, voice: 1.1, audio: 1.1 };
const clampRatio = (r) => Math.min(3, Math.max(0.33, r));

export function aspectOf(f) {
  return memo.get(f.uid) ?? DEFAULT[f.type] ?? 1.33;
}

export const knownAspect = (f) => memo.has(f.uid);

function save() {
  if (!dirty) return;
  dirty = false;
  const all = Object.fromEntries(Array.from(memo).slice(-6000));
  local.set("aspect", all);
}

export function setAspect(uid, ratio) {
  const r = Math.round(clampRatio(ratio) * 1000) / 1000;
  if (memo.get(uid) === r) return false;
  memo.set(uid, r);
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 600);
  return true;
}

// Resolves once every thumbnail has reported its size or `ms` has passed; the Table paints with what it knows by then.
export function probe(list, ms = 350) {
  const todo = list.filter((f) => f.urls?.thumb && !memo.has(f.uid));
  if (!todo.length) return Promise.resolve();
  return new Promise((resolve) => {
    let left = todo.length;
    const done = () => {
      if (--left <= 0) resolve();
    };
    const timer = setTimeout(resolve, ms);
    for (const f of todo) {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth && img.naturalHeight) setAspect(f.uid, img.naturalWidth / img.naturalHeight);
        done();
      };
      img.onerror = done;
      img.src = f.urls.thumb;
    }
    void timer;
  });
}
