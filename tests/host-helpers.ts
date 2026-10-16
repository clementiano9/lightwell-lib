import { join } from "node:path";
import { ROOT, type Sandbox } from "./helpers.ts";

export function tasteCommand(): string[] {
  if (process.env.TASTE_BIN) return [process.env.TASTE_BIN];
  return [process.execPath, join(ROOT, "src", "cli", "main.ts")];
}

export function lengthPrefixed(obj: unknown): Buffer {
  const body = Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj));
  const out = Buffer.alloc(4 + body.length);
  out.writeUInt32LE(body.length, 0);
  body.copy(out, 4);
  return out;
}

export function parseReplies(out: Buffer): Array<Record<string, any>> {
  const replies: Array<Record<string, any>> = [];
  let at = 0;
  while (at + 4 <= out.length) {
    const len = out.readUInt32LE(at);
    replies.push(JSON.parse(out.subarray(at + 4, at + 4 + len).toString("utf8")));
    at += 4 + len;
  }
  return replies;
}

export interface HostRun {
  replies: Array<Record<string, any>>;
  code: number;
  ms: number;
  stderr: string;
  rawBytes: number;
}

// Starts `taste native-host <origin>`, sends the messages the way Chrome would (in 64 KiB writes), closes stdin, and
// collects every reply. `chunk` writes the raw bytes in small pieces to prove the reader reassembles them.
export async function callHost(sb: Sandbox, origin: string | null, messages: unknown[], opts: { env?: Record<string, string>; chunk?: number } = {}): Promise<HostRun> {
  const t0 = performance.now();
  const proc = Bun.spawn([...tasteCommand(), "native-host", ...(origin ? [origin] : [])], {
    env: { ...sb.env, ...(opts.env ?? {}) },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdoutP = new Response(proc.stdout).arrayBuffer();
  const stderrP = new Response(proc.stderr).text();
  const data = Buffer.concat(messages.map(lengthPrefixed));
  const step = opts.chunk ?? 65536;
  try {
    for (let i = 0; i < data.length; i += step) {
      proc.stdin.write(data.subarray(i, i + step));
      await proc.stdin.flush();
    }
    await proc.stdin.end();
  } catch {
    /* the host may close early on an oversized message */
  }
  const code = await proc.exited;
  const out = Buffer.from(await stdoutP);
  return { replies: parseReplies(out), code, ms: performance.now() - t0, stderr: await stderrP, rawBytes: out.length };
}

export const percentile = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] ?? 0;
};
