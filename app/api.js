export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(method, path, body, signal) {
  const headers = {};
  if (method !== "GET") {
    headers["X-Lightwell"] = "1";
    if (body !== undefined) headers["Content-Type"] = "application/json";
  }
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin", signal });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    document.dispatchEvent(new CustomEvent("lw:offline"));
    throw new ApiError(0, "offline", "Lightwell is not answering");
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (res.status === 401) document.dispatchEvent(new CustomEvent("lw:unauthorized"));
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "error", data?.message ?? `request failed (${res.status})`);
  return data;
}

export const get = (path, signal) => request("GET", path, undefined, signal);
export const post = (path, body = {}) => request("POST", path, body);
export const patch = (path, body) => request("PATCH", path, body);
export const del = (path) => request("DELETE", path, undefined);

export const qs = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

// Pages through a cursor list until `want` items or the end.
export async function pages(path, params, want = 100, signal) {
  const items = [];
  let cursor;
  for (let i = 0; i < 20 && items.length < want; i++) {
    const r = await get(`${path}${qs({ ...params, cursor, limit: Math.min(100, want - items.length) })}`, signal);
    items.push(...r.items);
    if (!r.next) break;
    cursor = r.next;
  }
  return items;
}
