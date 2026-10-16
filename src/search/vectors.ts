import type { Database } from "bun:sqlite";
import { findTool } from "../core/tools.ts";

export const IMAGE_MODEL = "vision-featureprint-v1";
export const TEXT_MODEL = "nl-sentence-en-v1";

export function decodeB64(b64: string): Float32Array {
  return decodeVec(Buffer.from(b64, "base64"));
}

// SQLite blobs are not 4-byte aligned, so the bytes are copied into a fresh buffer.
export function decodeVec(bytes: Uint8Array): Float32Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4));
}

export const encodeVec = (v: Float32Array): Uint8Array => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

export function cosine(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

export function l2(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const d = a[i]! - b[i]!;
    s += d * d;
  }
  return Math.sqrt(s);
}

export function storeVector(db: Database, uid: string, kind: "image" | "text", model: string, v: Float32Array): void {
  db.query("INSERT OR REPLACE INTO vectors(uid, kind, model, dims, v) VALUES (?, ?, ?, ?, ?)").run(uid, kind, model, v.length, encodeVec(v));
}

export function hasVector(db: Database, uid: string, kind: "image" | "text"): boolean {
  return db.query("SELECT 1 AS x FROM vectors WHERE uid = ? AND kind = ?").get(uid, kind) !== null;
}

export function loadVector(db: Database, uid: string, kind: "image" | "text"): Float32Array | null {
  const row = db.query("SELECT v FROM vectors WHERE uid = ? AND kind = ?").get(uid, kind) as { v: Uint8Array } | null;
  return row ? decodeVec(row.v) : null;
}

export function loadTextVectors(db: Database, uids: readonly string[] | null): Map<string, Float32Array> {
  const out = new Map<string, Float32Array>();
  if (uids === null) {
    for (const r of db.query("SELECT uid, v FROM vectors WHERE kind = 'text'").all() as Array<{ uid: string; v: Uint8Array }>) out.set(r.uid, decodeVec(r.v));
    return out;
  }
  for (let i = 0; i < uids.length; i += 500) {
    const chunk = uids.slice(i, i + 500);
    const sql = `SELECT uid, v FROM vectors WHERE kind = 'text' AND uid IN (${chunk.map(() => "?").join(",")})`;
    for (const r of db.query(sql).all(...chunk) as Array<{ uid: string; v: Uint8Array }>) out.set(r.uid, decodeVec(r.v));
  }
  return out;
}

export interface Neighbour {
  uid: string;
  distance: number;
}

// Nearest look-alikes by feature-print distance; the frame itself is never its own neighbour.
export function nearestByLook(db: Database, uid: string, limit: number): Neighbour[] {
  const me = loadVector(db, uid, "image");
  if (!me) return [];
  const rows = db.query("SELECT uid, v FROM vectors WHERE kind = 'image' AND uid != ?").all(uid) as Array<{ uid: string; v: Uint8Array }>;
  return rows
    .map((r) => ({ uid: r.uid, distance: l2(me, decodeVec(r.v)) }))
    .sort((a, b) => a.distance - b.distance || (a.uid < b.uid ? -1 : 1))
    .slice(0, limit);
}

export interface EmbedJob {
  done: Promise<Float32Array | null>;
  kill(): void;
}

// NLEmbedding sentence vector from the helper; resolves to null when the helper or the embedding is unavailable.
export function spawnEmbed(text: string, env: Record<string, string | undefined> = process.env, timeoutMs = 3000): EmbedJob {
  const bin = findTool("lightwell-vision", env);
  if (!bin || !text.trim()) return { done: Promise.resolve(null), kill() {} };
  try {
    const proc = Bun.spawn([bin, "embed-text", text], { stdout: "pipe", stderr: "ignore", stdin: "ignore", env: env as Record<string, string> });
    const timer = setTimeout(() => proc.kill("SIGKILL"), timeoutMs);
    const done = (async () => {
      try {
        const out = await new Response(proc.stdout).text();
        if ((await proc.exited) !== 0) return null;
        const j = JSON.parse(out) as { data_b64?: string };
        return j.data_b64 ? decodeB64(j.data_b64) : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    })();
    return { done, kill: () => proc.kill("SIGKILL") };
  } catch {
    return { done: Promise.resolve(null), kill() {} };
  }
}

export const embedText = (text: string, env: Record<string, string | undefined> = process.env, timeoutMs = 3000): Promise<Float32Array | null> =>
  spawnEmbed(text, env, timeoutMs).done;

const QV_PREFIX = "qv:";
const QV_KEEP = 300;

// Query embeddings are remembered in the cache, so a repeated search does not start the helper again.
// A job started earlier (while modules loaded) can be handed in; it is stopped when the cache already has the answer.
export async function embedQuery(db: Database, text: string, env: Record<string, string | undefined> = process.env, job?: EmbedJob): Promise<Float32Array | null> {
  const key = QV_PREFIX + new Bun.CryptoHasher("sha1").update(text).digest("hex");
  try {
    const hit = db.query("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | null;
    if (hit) {
      job?.kill();
      return decodeB64(hit.value);
    }
  } catch {
    /* a cache without meta is rebuilt elsewhere */
  }
  const v = await (job ?? spawnEmbed(text, env)).done;
  if (!v) return null;
  try {
    db.query("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)").run(key, Buffer.from(encodeVec(v)).toString("base64"));
    const n = (db.query("SELECT count(*) AS n FROM meta WHERE key LIKE 'qv:%'").get() as { n: number }).n;
    if (n > QV_KEEP) db.query("DELETE FROM meta WHERE key IN (SELECT key FROM meta WHERE key LIKE 'qv:%' ORDER BY rowid LIMIT ?)").run(n - QV_KEEP + 50);
  } catch {
    /* read-only cache or lock contention: the vector is still usable */
  }
  return v;
}

export function hasTextVectors(db: Database): boolean {
  return db.query("SELECT 1 AS x FROM vectors WHERE kind = 'text' LIMIT 1").get() !== null;
}

// Starts the query embedding right away when there is anything to compare it with; null otherwise.
export function startEmbedding(db: Database, text: string, env?: Record<string, string | undefined>, job?: EmbedJob): Promise<Float32Array | null> | null {
  if (text.trim() && hasTextVectors(db)) return embedQuery(db, text, env, job);
  job?.kill();
  return null;
}
