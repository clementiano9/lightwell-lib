// Talking to the native host, and the saves that could not reach it. The host owns the durable queue for anything it
// received; this file only covers "the host could not be started or did not answer". Those messages wait in
// IndexedDB (no storage permission needed) until a later wake of the service worker can deliver them.
import { HOST_NAME } from "./message.js";

export const SEND_TIMEOUT_MS = 10000;
const DB_NAME = "lightwell";
const STORE = "pending";
const MAX_PENDING = 200;

export function sendNative(msg, timeoutMs = SEND_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("the native host did not answer")), timeoutMs);
    try {
      chrome.runtime.sendNativeMessage(HOST_NAME, msg, (reply) => {
        clearTimeout(timer);
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message));
        else if (reply === undefined) reject(new Error("the native host closed without a reply"));
        else resolve(reply);
      });
    } catch (e) {
      clearTimeout(timer);
      reject(e);
    }
  });
}

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const result = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(result.result ?? result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function listPending() {
  const rows = await run("readonly", (s) => s.getAll());
  return rows.sort((a, b) => a.at - b.at);
}

export const countPending = async () => (await run("readonly", (s) => s.count())) ?? 0;

export async function addPending(msg) {
  const rows = await listPending();
  if (rows.length >= MAX_PENDING) await removePending(rows[0].id);
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await run("readwrite", (s) => s.put({ id, at: Date.now(), tries: 0, msg }));
  return id;
}

export const removePending = (id) => run("readwrite", (s) => s.delete(id));

// Delivers waiting messages oldest first and stops at the first failure. Any reply, even a refusal, ends a message's
// wait: the host has it, and from there the host's own queue and the daemon take over.
export async function drainPending(send = sendNative) {
  let delivered = 0;
  for (const row of await listPending()) {
    try {
      await send(row.msg);
    } catch {
      break;
    }
    await removePending(row.id);
    delivered++;
  }
  return delivered;
}
