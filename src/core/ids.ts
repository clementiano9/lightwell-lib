const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const FOLD: Record<string, string> = { "ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "đ": "d", "ł": "l", "þ": "th", "ð": "d" };

// Lowercase ASCII words joined by "-", capped at `max` characters on a word boundary.
export function slugify(input: string, max = 40): string {
  const folded = input
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[ßæœøđłþð]/g, (c) => FOLD[c] ?? c)
    .replace(/['’]/g, "");
  const words = folded.match(/[a-z0-9]+/g) ?? [];
  let out = "";
  for (const w of words) {
    const next = out ? `${out}-${w}` : w;
    if (next.length > max) {
      if (!out) out = w.slice(0, max);
      break;
    }
    out = next;
  }
  return out;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function localDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function localHHMM(d: Date): string {
  return `${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

// ISO 8601 with the local UTC offset, e.g. 2026-07-02T19:37:04+01:00.
export function isoLocal(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return (
    `${localDate(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}` +
    `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`
  );
}

export function frameSlug(title: string, type: string, d: Date): string {
  return slugify(title) || `${type}-${localHHMM(d)}`;
}

// `YYYY-MM-DD-<slug>`; collisions get -2, -3, ...
export function makeId(d: Date, slug: string, taken: (id: string) => boolean): string {
  const base = `${localDate(d)}-${slug}`;
  if (!taken(base)) return base;
  for (let n = 2; ; n++) {
    const id = `${base}-${n}`;
    if (!taken(id)) return id;
  }
}

function defaultRandom(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

const RAND_MAX = 1n << 80n;

function encodeTime(ms: number): string {
  let out = "";
  let t = ms;
  for (let i = 0; i < 10; i++) {
    out = CROCKFORD[t % 32]! + out;
    t = Math.floor(t / 32);
  }
  return out;
}

function encodeRandom(v: bigint): string {
  let out = "";
  let r = v;
  for (let i = 0; i < 16; i++) {
    out = CROCKFORD[Number(r & 31n)]! + out;
    r >>= 5n;
  }
  return out;
}

function randomBig(bytes: Uint8Array): bigint {
  let v = 0n;
  for (const b of bytes) v = (v << 8n) | BigInt(b);
  return v;
}

// Monotonic within a millisecond: the random part is incremented instead of redrawn.
export function ulidFactory(random: (n: number) => Uint8Array = defaultRandom): (now?: number) => string {
  let lastTime = -1;
  let lastRand = 0n;
  return (now = Date.now()) => {
    let time = Math.max(now, lastTime);
    if (time === lastTime) {
      lastRand += 1n;
      if (lastRand >= RAND_MAX) {
        time += 1;
        lastRand = randomBig(random(10));
      }
    } else {
      lastRand = randomBig(random(10));
    }
    lastTime = time;
    return encodeTime(time) + encodeRandom(lastRand);
  };
}

export const ulid = ulidFactory();
