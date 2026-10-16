// Lightwell service worker. Every listener is registered at the top level, synchronously, and nothing needed after a
// restart lives in memory: Chrome stops this worker after 30 s idle and starts it again for the next event.
import { buildMessage, eventMessage, isKeepable, kindForMenu, labelFor, noteMessage } from "./lib/message.js";
import { readPageMeta, renderMark, shrinkShot } from "./lib/mark.js";
import { addPending, countPending, drainPending, sendNative } from "./lib/transport.js";

const ICON_HOLD_MS = 2000;
const RETRY_MS = 30000;

// Read by the end to end test; reset whenever Chrome restarts the worker, by design.
const state = (self.lightwell = { lastKeep: null, icon: "base", iconEpoch: 0, iconTimer: 0, retryTimer: 0, lastFailed: false });

const iconPaths = (name) => Object.fromEntries([16, 32, 48, 128].map((s) => [s, `icons/${name}-${s}.png`]));

async function setIcon(name) {
  state.icon = name;
  state.iconEpoch++;
  try {
    await chrome.action.setIcon({ path: iconPaths(name) });
  } catch {
    /* the icon is a hint, never a reason to fail a save */
  }
}

// kept shows for 2 s and then the resting icon returns; failed stays until a later keep succeeds or the waiting saves are delivered.
async function flashIcon(name) {
  clearTimeout(state.iconTimer);
  await setIcon(name);
  if (name === "kept") state.iconTimer = setTimeout(() => void restingIcon(), ICON_HOLD_MS);
}

async function restingIcon() {
  const epoch = state.iconEpoch;
  let waiting = 0;
  try {
    waiting = await countPending();
  } catch {
    /* IndexedDB can be unavailable in odd profiles; show the resting icon */
  }
  // A keep that flashed its own icon while the count was being read is newer than this answer.
  if (epoch === state.iconEpoch) await setIcon(waiting > 0 || state.lastFailed ? "failed" : "base");
}

async function drain() {
  let delivered = 0;
  try {
    delivered = await drainPending();
    if (delivered > 0 && (await countPending()) === 0) state.lastFailed = false;
    if (delivered > 0 || (await countPending()) === 0) await restingIcon();
    else {
      await setIcon("failed");
      clearTimeout(state.retryTimer);
      state.retryTimer = setTimeout(() => void drain(), RETRY_MS);
    }
  } catch {
    /* try again on the next wake */
  }
  return delivered;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

async function captureShot(tab) {
  try {
    const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 60 });
    return await shrinkShot(url);
  } catch {
    return null;
  }
}

async function readMeta(tab) {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readPageMeta });
    return res?.result ?? {};
  } catch {
    return {};
  }
}

async function showMark(tab, spec) {
  if (!tab || tab.id === undefined) return null;
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: renderMark, args: [spec] });
    return Number(res?.result) || null;
  } catch {
    return null;
  }
}

async function keep(kind, ctx) {
  const t0 = Date.now();
  const tab = ctx.tab;
  let shot = null;
  let meta = {};
  if (kind === "page" && tab) [shot, meta] = await Promise.all([captureShot(tab), readMeta(tab)]);
  const preparedAt = Date.now();
  const msg = buildMessage(kind, { ...ctx, ogImage: meta.ogImage, shotB64: shot?.full });

  if (!isKeepable(msg.url)) {
    state.lastFailed = true;
    await flashIcon("failed");
    state.lastKeep = { kind, ok: false, error: "unsupported_url", label: "not kept", at: t0 };
    return state.lastKeep;
  }

  let reply;
  const sendAt = Date.now();
  try {
    reply = await sendNative(msg);
    // The host answered but could not queue the capture either (its disk is unusable): keep it here.
    if (reply.retry === true) {
      await addPending(msg).catch(() => {});
      state.retryTimer = setTimeout(() => void drain(), RETRY_MS);
    }
  } catch (e) {
    await addPending(msg).catch(() => {});
    state.retryTimer = setTimeout(() => void drain(), RETRY_MS);
    reply = { ok: false, error: "host_unreachable", label: "not kept, retrying", detail: String(e?.message ?? e) };
  }
  const replyAt = Date.now();
  const ok = reply.ok === true;
  const label = labelFor(reply);
  const markCalledAt = Date.now();
  const shownAt = await showMark(tab, { label, ok, thumb: shot ? `data:image/jpeg;base64,${shot.small}` : null, uid: ok ? reply.uid : null });
  const markReturnedAt = Date.now();
  state.lastFailed = !ok;
  await flashIcon(ok ? "kept" : "failed");

  state.lastKeep = { kind, ok, label, uid: reply.uid ?? null, error: reply.error ?? null, queued: reply.queued === true, at: t0, replyAt, shownAt, invokeToReplyMs: replyAt - t0, markMs: shownAt ? shownAt - replyAt : null, markShown: shownAt !== null, markCallMs: markReturnedAt - markCalledAt, doneMs: Date.now() - t0, prepareMs: preparedAt - t0, sendMs: replyAt - sendAt, shotBytes: shot ? shot.full.length : 0 };
  if (shownAt) sendNative(eventMessage("mark", shownAt - replyAt)).catch(() => {});
  return state.lastKeep;
}

export async function keepPage(tab) {
  return keep("page", { tab: tab ?? (await activeTab()) });
}

export async function keepContext(info, tab) {
  const kind = kindForMenu(info?.menuItemId);
  if (!kind) return null;
  return keep(kind, { tab: tab ?? (await activeTab()), info });
}

self.keepPage = keepPage;
self.keepContext = keepContext;
// Used by the end to end test to deliver the waiting saves and to count them.
self.lightwellDrain = drain;
self.lightwellPending = countPending;

function buildMenus() {
  chrome.contextMenus.removeAll(() => {
    const items = [
      ["keep-page", "Keep page", ["page"]],
      ["keep-selection", "Keep selection", ["selection"]],
      ["keep-image", "Keep image", ["image"]],
      ["keep-link", "Keep link", ["link"]],
      ["keep-video", "Keep video", ["video"]],
    ];
    for (const [id, title, contexts] of items) chrome.contextMenus.create({ id, title, contexts }, () => void chrome.runtime.lastError);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  buildMenus();
  void restingIcon();
});
chrome.runtime.onStartup.addListener(() => {
  void drain();
});
chrome.action.onClicked.addListener((tab) => void keepPage(tab));
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "keep-page") void keepPage(tab);
});
chrome.contextMenus.onClicked.addListener((info, tab) => void keepContext(info, tab));

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.type === "lightwell:note" && sender.id === chrome.runtime.id) {
    sendNative(noteMessage(m.uid, m.text)).catch(() => addPending(noteMessage(m.uid, m.text)).then(() => drain()));
    return false;
  }
  // Only the extension's own pages may ask for a keep; a content script on a web page may not.
  if (m?.type === "lightwell:keep-page" && sender.id === chrome.runtime.id && String(sender.url).startsWith(chrome.runtime.getURL(""))) {
    (async () => {
      const tab = Number.isInteger(m.tabId) ? await chrome.tabs.get(m.tabId) : undefined;
      reply(await keepPage(tab));
    })();
    return true;
  }
  return false;
});

void drain();
