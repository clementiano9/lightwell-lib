const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const parseDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

// "12 Sep", with the year only when it is not this one.
export function shortDate(iso, now = new Date()) {
  const d = parseDate(iso);
  if (!d) return "";
  return `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ""}`;
}

export function monthKey(iso) {
  const d = parseDate(iso);
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : "0000-00";
}

export const monthLabel = (key, now = new Date()) => (Number(key.slice(0, 4)) === now.getFullYear() ? MONTHS[Number(key.slice(5)) - 1] ?? "" : monthName(key));

export const monthName = (key) => `${MONTHS[Number(key.slice(5)) - 1] ?? ""} ${key.slice(0, 4)}`;

export function clock(iso) {
  const d = parseDate(iso);
  return d ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
}

export function dayLabel(iso, now = new Date()) {
  const d = parseDate(iso);
  if (!d) return "";
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, now)) return "today";
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (same(d, y)) return "yesterday";
  return shortDate(iso, now);
}

export const hexOf = (c) => String(c).replace(/^#/, "").toLowerCase();

export const isFresh = (f) => f.state === "latent" || f.state === "developing";

// Screen-reader name of a frame (step 6 B5): never relies on the finish alone.
export function frameName(f, { dimmed = false } = {}) {
  const parts = [f.title || "untitled", f.type === "video" ? "clip" : f.type];
  if (f.mood?.length) parts.push(f.mood.join(" and "));
  parts.push(`kept ${shortDate(f.captured_at)}`);
  let s = parts.join(", ");
  if (isFresh(f)) s += ", developing";
  else if (f.state === "failed") s += ", could not be developed";
  if (f.cloud === "sent") s += ", sent out";
  if (dimmed) s += ", faded by the colour and light sliders";
  return s;
}

// Where it was kept from. Chrome writes "<page title> · <address>"; everything else writes plain words.
export function contextOf(f) {
  const raw = (f.source?.context ?? "").trim();
  const m = /^(.*?)(?:^|\s·\s)((?:https?:\/\/)?[^\s/·]+\.[^\s·]+)$/.exec(raw);
  if (!m) return { text: raw, href: null };
  try {
    const url = new URL(/^https?:/.test(m[2]) ? m[2] : `https:${"//"}${m[2]}`);
    return { text: m[1].trim() || url.host.replace(/^www\./, ""), href: url.href };
  } catch {
    return { text: raw, href: null };
  }
}

export const kept = (f) => `kept ${shortDate(f.captured_at)}`;

export const sourceHost = (f) => {
  const url = f.source?.url;
  if (url) {
    try {
      return new URL(url).host.replace(/^www\./, "");
    } catch {
      return String(url).slice(0, 40);
    }
  }
  return f.source?.app ?? "";
};

const STATUS_LINE = /^(?:[A-Za-z]{0,3}\d{1,2}:\d{2}(?:\s?[AP]M)?|[AP]M|\d{1,3}%|LTE|[345]G|Wi-?Fi)$/i;

// What OCR read, minus the phone's status bar and stray marks, in one line of about 120 characters.
export function tidyWords(raw, max = 120) {
  const full = String(raw ?? "").trim();
  const lines = [];
  for (const line of full.split(/\r?\n/)) {
    const t = line.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).join(" ").replace(/^\d{1,2}:\d{2}(?:\s?[AP]M)?\s+(?=\S)/i, "");
    if (!t || STATUS_LINE.test(t)) continue;
    if ((t.match(/[\p{L}\p{N}]/gu) ?? []).length < 3) continue;
    if (lines[lines.length - 1] !== t) lines.push(t);
  }
  const joined = lines.join(" ");
  if (joined.length <= max) return { short: joined, full, more: full.replace(/\s+/g, " ") !== joined };
  const cut = joined.slice(0, max).replace(/\s+\S*$/, "").replace(/[\s,;:.\-]+$/, "");
  return { short: `${cut}…`, full, more: true };
}

export function plural(n, one, many) {
  return n === 1 ? one : many;
}

const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

// The daemon's terse reason ('words: "grainy", "dusk"; owner note') as a sentence the owner would say. Anything unfamiliar comes back as it was.
export function whySentence(raw) {
  const line = String(raw ?? "").trim();
  if (!line) return "";
  if (/\.\.\.$/.test(line)) return line;
  const clauses = [];
  for (const part of line.split(/;\s+/)) {
    let m;
    if ((m = /^words:\s*(.+)$/.exec(part))) {
      const words = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
      if (!words.length) return line;
      clauses.push(`matches the ${plural(words.length, "word", "words")} ${list(words)}`);
    } else if ((m = /^palette near\s+(.+)$/.exec(part))) {
      const names = m[1].split(/,\s*/).map((x) => x.replace(/\s*#?[0-9a-f]{6}\s*$/i, "").trim()).filter(Boolean);
      if (!names.length) return line;
      clauses.push(`its palette is near ${list(names)}`);
    } else if ((m = /^light:\s*(.+)$/.exec(part))) {
      clauses.push(`the light reads ${list(m[1].split(/,\s*/).filter(Boolean))}`);
    } else if (part === "owner note") clauses.push("the note mentions it");
    else if ((m = /^used (\d+)x$/.exec(part))) clauses.push(Number(m[1]) === 1 ? "used once before" : `used ${m[1]} times before`);
    else if ((m = /^pinned:\s*(.+)$/.exec(part))) clauses.push(`pinned in ${m[1]}`);
    else if (part === "similar look") clauses.push("looks like a frame already chosen");
    else if (part === "general taste") clauses.push("fits the general taste");
    else if (part === "weak match") clauses.push("a weak match");
    else return line;
  }
  if (!clauses.length) return line;
  const text = clauses.join("; ");
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

export const stampLine = (n) => `Lightwell: ${n} ${plural(n, "reference", "references")}, run \`taste why\``;

export const libRoot = (f) => (f?.path ? f.path.replace(/\/frames\/[^/]+$/, "") : "");

// "~/Taste" when the library sits where the design says it does, the real folder otherwise.
export const showPath = (p) => String(p).replace(/^\/Users\/[^/]+\/Taste(?=\/|$)/, "~/Taste");

export const letGoLine = (f) => `let go. moved to ${showPath(libRoot(f) || "~/Taste")}/let-go, not deleted.`;
