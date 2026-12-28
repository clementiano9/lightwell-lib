// The only module allowed to open a network connection. It counts calls per stage and refuses all of them
// when TASTE_NET=deny, so "cloud off means zero calls for local files" (PRD 8, P7) can be checked from the counters.

export class NetDenied extends Error {
  constructor() {
    super("network access is denied (TASTE_NET=deny)");
  }
}

export interface NetCounter {
  total: number;
  byStage: Record<string, number>;
}

export const newCounter = (): NetCounter => ({ total: 0, byStage: {} });

export function netDenied(env: Record<string, string | undefined> = process.env): boolean {
  return env.TASTE_NET === "deny";
}

export function countCall(counter: NetCounter | undefined, stage: string): void {
  if (!counter) return;
  counter.total++;
  counter.byStage[stage] = (counter.byStage[stage] ?? 0) + 1;
}

// For a call another program makes on our behalf (the claude CLI): the same deny gate and the same count.
export function netExternal(stage: string, opts: { counter?: NetCounter; env?: Record<string, string | undefined> }): void {
  if (netDenied(opts.env)) throw new NetDenied();
  countCall(opts.counter, stage);
}

export interface NetResponse {
  status: number;
  url: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface NetOptions {
  counter?: NetCounter;
  timeoutMs?: number;
  maxBytes?: number;
  env?: Record<string, string | undefined>;
}

const USER_AGENT = "Lightwell/0.1 (local reference library)";

// Reads at most maxBytes; a longer body aborts the request instead of filling memory.
export async function netGet(stage: string, url: string, opts: NetOptions = {}): Promise<NetResponse> {
  if (netDenied(opts.env)) throw new NetDenied();
  countCall(opts.counter, stage);
  const timeoutMs = opts.timeoutMs ?? 8000;
  const maxBytes = opts.maxBytes ?? 5 * 1024 * 1024;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, redirect: "follow", headers: { "user-agent": USER_AGENT, accept: "text/html,image/*;q=0.9,*/*;q=0.5" } });
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > maxBytes) {
      ctl.abort();
      throw new Error("too-large");
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = res.body?.getReader();
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          ctl.abort();
          throw new Error("too-large");
        }
        chunks.push(value);
      }
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.byteLength;
    }
    return { status: res.status, url: res.url || url, contentType: res.headers.get("content-type") ?? "", bytes };
  } catch (e) {
    if (ctl.signal.aborted && (e as Error).message !== "too-large") throw new Error("timeout");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Same deny-gate and counting as netGet, for the one stage (cloud, provider: api) that sends a body instead of fetching one.
export async function netPost(stage: string, url: string, body: string, opts: NetOptions & { headers: Record<string, string> }): Promise<NetResponse> {
  if (netDenied(opts.env)) throw new NetDenied();
  countCall(opts.counter, stage);
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "POST", signal: ctl.signal, headers: { "user-agent": USER_AGENT, ...opts.headers }, body });
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { status: res.status, url: res.url || url, contentType: res.headers.get("content-type") ?? "", bytes };
  } catch (e) {
    if (ctl.signal.aborted) throw new Error("timeout");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
