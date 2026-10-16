import type { Subprocess } from "bun";
import { findTool } from "../core/tools.ts";
import { decodeB64 } from "./vectors.ts";

export interface EmbedServer {
  // Sentence vector for a text, or null when the helper is missing, too slow or has no vector for it.
  embed(text: string, timeoutMs?: number): Promise<Float32Array | null>;
  close(): void;
}

interface Child {
  proc: Subprocess<"pipe", "pipe", "ignore">;
  queue: Array<(v: Float32Array | null) => void>;
}

// After a stop the next request waits this long, doubling for each helper that dies in a row (capped), so a helper that cannot
// start is not respawned on every prompt but one that was killed once is back for the next prompt.
const RESTART_AFTER_MS = 250;
const MAX_RESTART_MS = 5_000;
// A resident process holds about 35 MB; after this long without a request it is stopped and the next request starts it again.
const IDLE_MS = 30 * 60 * 1000;

function parseLine(line: string): Float32Array | null {
  try {
    const j = JSON.parse(line) as { data_b64?: string };
    return j.data_b64 ? decodeB64(j.data_b64) : null;
  } catch {
    return null;
  }
}

// One resident `lightwell-vision embed-text --serve`. It starts on the first use and again after it dies or is cut off for
// being slow, so the model load (about 60 ms) is paid once and not on every prompt.
export function createEmbedServer(env: Record<string, string | undefined> = process.env, idleMs: number = IDLE_MS): EmbedServer {
  let child: Child | null = null;
  let retryAt = 0;
  let deaths = 0;
  let idle: ReturnType<typeof setTimeout> | null = null;

  // A stop that was not asked for: the next start waits 250 ms, then 500 ms, ... for each death in a row.
  function died(): void {
    retryAt = Date.now() + Math.min(MAX_RESTART_MS, RESTART_AFTER_MS * 2 ** Math.min(deaths, 5));
    deaths++;
  }

  function stopChild(): void {
    const c = child;
    child = null;
    try {
      c?.proc.kill();
    } catch {
      /* already gone */
    }
  }
  function touch(): void {
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => {
      if (child && child.queue.length > 0) touch();
      else {
        // The old process is still exiting; a request in that instant must not start a second one beside it.
        stopChild();
        retryAt = Date.now() + RESTART_AFTER_MS;
      }
    }, idleMs);
    idle.unref();
  }

  function start(): Child | null {
    const bin = findTool("lightwell-vision", env);
    if (!bin) {
      died();
      return null;
    }
    let proc: Child["proc"];
    try {
      proc = Bun.spawn([bin, "embed-text", "--serve"], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: env as Record<string, string> });
    } catch {
      died();
      return null;
    }
    const c: Child = { proc, queue: [] };
    void (async () => {
      const decoder = new TextDecoder();
      let buf = "";
      try {
        for await (const chunk of proc.stdout) {
          buf += decoder.decode(chunk, { stream: true });
          for (let nl = buf.indexOf("\n"); nl !== -1; nl = buf.indexOf("\n")) {
            const line = buf.slice(0, nl);
            buf = buf.slice(nl + 1);
            c.queue.shift()?.(parseLine(line));
          }
        }
      } catch {
        /* the process went away */
      }
      for (const wait of c.queue.splice(0)) wait(null);
      if (child === c) {
        child = null;
        died();
      }
    })();
    return c;
  }

  return {
    embed(text, timeoutMs = 1500) {
      if (!text.trim()) return Promise.resolve(null);
      if (!child) {
        if (Date.now() < retryAt) return Promise.resolve(null);
        child = start();
        if (!child) return Promise.resolve(null);
      }
      const c = child;
      touch();
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            c.proc.kill();
          } catch {
            /* already gone */
          }
          resolve(null);
        }, timeoutMs);
        c.queue.push((v) => {
          clearTimeout(timer);
          if (v) deaths = 0;
          touch();
          resolve(v);
        });
        try {
          c.proc.stdin.write(JSON.stringify(text) + "\n");
          void c.proc.stdin.flush();
        } catch {
          clearTimeout(timer);
          resolve(null);
        }
      });
    },
    close() {
      if (idle) clearTimeout(idle);
      retryAt = Infinity;
      stopChild();
    },
  };
}
