// Builds the message the native host receives (PRD 5.19). Pure functions, no chrome.* calls, so node tests can import it.

export const HOST_NAME = "com.lightwell.taste";
export const TEXT_CAP = 20000;
export const KINDS = ["page", "selection", "image", "link", "video"];

export const MENU_KINDS = {
  "keep-page": "page",
  "keep-selection": "selection",
  "keep-image": "image",
  "keep-link": "link",
  "keep-video": "video",
};

const str = (v) => (typeof v === "string" ? v : "");
const isWeb = (u) => /^https?:\/\//i.test(u);

export function capText(text, cap = TEXT_CAP) {
  const t = str(text);
  return t.length > cap ? t.slice(0, cap) : t;
}

// `ctx` carries what the browser gave us: the tab ({url, title}) and, for a context menu click, its `info`.
// Every key is always present so the host never has to guess between missing and empty.
export function buildMessage(kind, ctx = {}) {
  if (!KINDS.includes(kind)) throw new Error(`unknown kind ${kind}`);
  const tab = ctx.tab ?? {};
  const info = ctx.info ?? {};
  const pageUrl = str(info.pageUrl) || str(tab.url);
  const msg = {
    v: 1,
    kind,
    url: pageUrl,
    title: str(tab.title),
    text: "",
    src: "",
    page_url: pageUrl,
    og_image: str(ctx.ogImage),
    shot_b64: str(ctx.shotB64) || null,
  };
  switch (kind) {
    case "selection":
      msg.text = capText(info.selectionText ?? ctx.selection);
      break;
    case "image":
      msg.src = str(info.srcUrl);
      msg.url = msg.src;
      break;
    case "link":
      msg.src = str(info.linkUrl);
      msg.url = msg.src;
      break;
    case "video":
      msg.src = str(info.srcUrl);
      msg.url = isWeb(msg.src) ? msg.src : pageUrl;
      break;
    default:
      break;
  }
  return msg;
}

export function noteMessage(uid, note) {
  return { v: 1, kind: "note", uid: str(uid), text: capText(note, 2000) };
}

export function eventMessage(name, ms) {
  return { v: 1, kind: "event", name: str(name), ms: Math.max(0, Math.round(Number(ms) || 0)) };
}

export function kindForMenu(menuItemId) {
  return MENU_KINDS[String(menuItemId)] ?? null;
}

// Pages the extension cannot keep or draw on. The icon swap is the only feedback there.
export function isKeepable(url) {
  return isWeb(str(url)) || /^data:image\//i.test(str(url));
}

// The label the mark shows for a host reply or a transport failure.
export function labelFor(reply) {
  if (reply && reply.ok) return reply.label || (reply.duplicate ? "already kept" : "kept · fresh");
  if (reply && reply.label) return reply.label;
  return "not kept, retrying";
}
