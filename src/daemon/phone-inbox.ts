import { readFileSync, readdirSync, rmSync, statSync, watch, type FSWatcher } from "node:fs";
import { join } from "node:path";
import { ingest, type IngestInput } from "../core/ingest.ts";
import { frameRel } from "../core/library.ts";
import { TEXT_SUFFIX, companionNamesFor, companionSuffix, parseSidecar, parseTextShare, resolvePhoneInboxes, type InboxTarget, type Sidecar } from "../core/phone.ts";
import { enqueue, isRetryable } from "../core/queue.ts";
import type { Daemon } from "./context.ts";

const PARTIAL = /\.(crdownload|part|tmp|download|partial)$/i;
const MAX_TRIES = 3;
const REQUEST_AGAIN_MS = 30_000;

export type DownloadRunner = (file: string) => Promise<void>;

export interface PhoneInboxOptions {
  target?: InboxTarget;
  // A file is taken once its size and mtime have not changed for this long.
  stableMs?: number;
  // How long a file waits for its sidecar (or a sidecar for its file) before it is kept alone.
  graceMs?: number;
  activeMs?: number;
  idleMs?: number;
  // Poll period while the folder is missing or unreadable.
  slowMs?: number;
  download?: DownloadRunner;
  now?: () => number;
}

export interface PhoneInbox {
  // The first watched folder; dirs lists all of them.
  dir: string;
  dirs: string[];
  scan(): Promise<number>;
  stop(): void;
}

// brctl asks iCloud to fetch a placeholder's content; the file then appears under its real name.
export const brctlDownload: DownloadRunner = async (file) => {
  const p = Bun.spawn(["/usr/bin/brctl", "download", file], { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
  const timer = setTimeout(() => p.kill(), 30_000);
  try {
    await p.exited;
  } finally {
    clearTimeout(timer);
  }
};

interface Seen {
  size: number;
  mtimeMs: number;
  since: number;
  first: number;
}

interface Item {
  media: string | null;
  sidecar: string | null;
}

const decodeUtf8 = (bytes: Uint8Array): string | null => {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};

const stemOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
};

// "x.png.icloud" and ".x.png.icloud" both stand for x.png that has not been downloaded yet.
const placeholderFor = (name: string): string | null => {
  const m = /^\.?(.+)\.icloud$/.exec(name);
  return m ? m[1]! : null;
};

// Watches every folder the owner's phone may write to (the iCloud Drive one and the Shortcuts one by default).
export function startPhoneInbox(d: Daemon, opts: PhoneInboxOptions = {}): PhoneInbox | null {
  const targets = opts.target ? [opts.target] : resolvePhoneInboxes(d.paths, process.env, d.config());
  const dirs = [...new Set(targets.map((t) => t.dir).filter((x): x is string => !!x))];
  if (!dirs.length) return null;
  const parts = dirs.map((dir) => watchFolder(d, dir, opts));
  return {
    dir: dirs[0]!,
    dirs,
    async scan() {
      const waits = await Promise.all(parts.map((p) => p.scan()));
      return waits.every((w) => w < 0) ? -1 : waits.reduce((a, w) => a + Math.max(0, w), 0);
    },
    stop() {
      for (const p of parts) p.stop();
    },
  };
}

function watchFolder(d: Daemon, dir: string, opts: PhoneInboxOptions): { scan(): Promise<number>; stop(): void } {
  const stableMs = opts.stableMs ?? 2000;
  const graceMs = opts.graceMs ?? 5000;
  const activeMs = opts.activeMs ?? 500;
  const idleMs = opts.idleMs ?? 3000;
  const slowMs = opts.slowMs ?? 30_000;
  const download = opts.download ?? brctlDownload;
  const now = opts.now ?? Date.now;

  const seen = new Map<string, Seen>();
  const tries = new Map<string, number>();
  const broken = new Set<string>();
  const requested = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let watcher: FSWatcher | null = null;
  let running: Promise<number> | null = null;
  let stopped = false;
  let lastProblem = "";

  const report = (problem: string) => {
    if (problem === lastProblem) return;
    lastProblem = problem;
    if (problem) d.log(`phone inbox ${dir}: ${problem}`);
  };

  function track(name: string): Seen | null {
    let st;
    try {
      st = statSync(join(dir, name));
    } catch {
      seen.delete(name);
      return null;
    }
    const prev = seen.get(name);
    const t = now();
    if (prev && prev.size === st.size && prev.mtimeMs === st.mtimeMs) return prev;
    const next = { size: st.size, mtimeMs: st.mtimeMs, since: t, first: prev?.first ?? t };
    seen.set(name, next);
    return next;
  }

  function sidecarOf(media: string, sidecars: Set<string>): string | null {
    return companionNamesFor(media).find((n) => sidecars.has(n)) ?? null;
  }

  function inputFor(item: Item, sc: Sidecar | null): IngestInput | null {
    // The shared text rides along as the note when the item is a file or a link; on its own it is the frame.
    const parts = [sc?.note, item.media || sc?.url ? sc?.text : undefined].filter((x): x is string => !!x);
    const note = parts.length ? parts.join("\n\n") : undefined;
    const capturedAt = sc?.captured_at ? new Date(sc.captured_at) : undefined;
    if (item.media) {
      return { kind: "file", path: join(dir, item.media), via: "phone", note, capturedAt, source: sc?.url ? { context: sc.url } : undefined };
    }
    if (sc?.url) return { kind: "url", url: sc.url, via: "phone", note, capturedAt };
    if (sc?.text) return { kind: "text", text: sc.text, via: "phone", note: sc.note, capturedAt };
    return null;
  }

  async function keep(key: string, item: Item): Promise<boolean> {
    let sc: Sidecar | null = null;
    if (item.sidecar) {
      const bytes = readFileSync(join(dir, item.sidecar));
      if (item.sidecar.endsWith(TEXT_SUFFIX)) {
        const text = decodeUtf8(bytes);
        if (text === null) d.log(`phone inbox: ${item.sidecar} is not UTF-8 text (binary data or a NUL byte), skipped`);
        sc = text === null ? null : parseTextShare(text);
      } else {
        sc = parseSidecar(bytes.toString("utf8"));
        if (!sc) d.log(`phone inbox: ${item.sidecar} is not valid JSON, kept without its note`);
      }
    }
    let input = inputFor(item, sc);
    if (!input) {
      if (item.sidecar && !item.media) {
        d.log(`phone inbox: ${item.sidecar} has no url or text and no file to go with, left alone`);
        broken.add(key);
      }
      return false;
    }
    try {
      let r;
      try {
        r = ingest(d.paths, input);
      } catch (e) {
        // A page address that is not http(s) can still be kept as the text that was shared.
        if (input.kind === "url" && sc?.text && !isRetryable(e)) {
          input = { kind: "text", text: sc.text, via: "phone", note: sc.note, capturedAt: input.capturedAt };
          r = ingest(d.paths, input);
        } else throw e;
      }
      if (!r.duplicate) d.indexRel(frameRel(r.id));
      d.emit("capture", { via: "phone", duplicate: r.duplicate });
    } catch (e) {
      const n = (tries.get(key) ?? 0) + 1;
      tries.set(key, n);
      d.log(`phone inbox: could not keep ${key}: ${(e as Error).message}`);
      if (!isRetryable(e)) {
        broken.add(key);
        return false;
      }
      if (n < MAX_TRIES) return false;
      try {
        enqueue(d.paths, input, (e as Error).message);
      } catch {
        return false;
      }
    }
    for (const name of [item.media, item.sidecar]) {
      if (!name) continue;
      rmSync(join(dir, name), { force: true });
      seen.delete(name);
    }
    tries.delete(key);
    return true;
  }

  async function scanOnce(): Promise<number> {
    let entries: string[];
    try {
      entries = readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => e.name);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      report(code === "EPERM" || code === "EACCES" ? "macOS blocked reading the folder (run taste doctor)" : code === "ENOENT" ? "the folder does not exist yet" : `cannot read the folder: ${(e as Error).message}`);
      return -1;
    }
    report("");

    const media: string[] = [];
    const sidecars = new Set<string>();
    const placeholders: string[] = [];
    for (const name of entries) {
      const real = placeholderFor(name);
      if (real) placeholders.push(real);
      else if (name.startsWith(".") || PARTIAL.test(name)) continue;
      else if (companionSuffix(name)) sidecars.add(name);
      else media.push(name);
    }
    const present = new Set(entries);
    let waiting = 0;
    let kept = 0;
    const t = now();

    const awaited = new Set<string>();
    for (const real of placeholders) {
      if (present.has(real)) continue;
      awaited.add(real);
      waiting++;
      const last = requested.get(real) ?? -Infinity;
      if (t - last >= REQUEST_AGAIN_MS) {
        requested.set(real, t);
        try {
          await download(join(dir, real));
        } catch (e) {
          d.log(`phone inbox: brctl download failed for ${real}: ${(e as Error).message}`);
        }
      }
    }
    for (const real of [...requested.keys()]) if (!awaited.has(real)) requested.delete(real);
    const placeholderHolds = (candidates: string[]) => [...awaited].some((a) => candidates.includes(a));

    const items: Item[] = [];
    const claimed = new Set<string>();
    for (const m of media) {
      const sc = sidecarOf(m, sidecars);
      if (sc) claimed.add(sc);
      items.push({ media: m, sidecar: sc });
    }
    for (const s of sidecars) if (!claimed.has(s)) items.push({ media: null, sidecar: s });

    for (const item of items) {
      const names = [item.media, item.sidecar].filter((n): n is string => !!n);
      const key = names.join("+");
      if (broken.has(key)) continue;
      const states = names.map(track);
      if (states.some((s) => s === null)) continue;
      const stable = states.every((s) => t - s!.since >= stableMs);
      let ready = stable;
      if (ready && (!item.media || !item.sidecar)) {
        const alone = item.media ?? item.sidecar!;
        const partnerPending = item.media
          ? placeholderHolds(companionNamesFor(item.media))
          : [...awaited].some((a) => {
              const stem = alone.slice(0, -companionSuffix(alone)!.length);
              return a === stem || stemOf(a) === stem;
            });
        ready = !partnerPending && t - seen.get(alone)!.first >= graceMs;
      }
      if (!ready) {
        waiting++;
        continue;
      }
      try {
        if (await keep(key, item)) kept++;
        else waiting++;
      } catch (e) {
        d.log(`phone inbox: ${key}: ${(e as Error).message}`);
        waiting++;
      }
    }
    for (const name of [...seen.keys()]) if (!present.has(name)) seen.delete(name);
    if (kept > 0) d.onLibraryChanged();
    return waiting;
  }

  function scan(): Promise<number> {
    running ??= scanOnce().finally(() => {
      running = null;
    });
    return running;
  }

  // The folder may not exist yet (the Shortcut creates it on its first share); the slow poll attaches the watcher later.
  function attachWatcher(): void {
    if (watcher || stopped) return;
    try {
      watcher = watch(dir, { persistent: false }, () => schedule(100));
    } catch {
      watcher = null;
    }
  }

  function schedule(ms: number): void {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      let waiting = -1;
      try {
        waiting = await scan();
        if (waiting >= 0) attachWatcher();
      } catch (e) {
        d.log(`phone inbox scan failed: ${(e as Error).message}`);
      }
      schedule(waiting < 0 ? slowMs : waiting > 0 ? activeMs : idleMs);
    }, ms);
    timer.unref?.();
  }

  schedule(50);

  return {
    scan,
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      watcher?.close();
    },
  };
}
