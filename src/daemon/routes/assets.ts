import { realpathSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { assetsDir } from "../../core/paths.ts";
import { fail, type Route } from "../http.ts";

const ASSET_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

// Every segment is decoded and checked on its own, then the result must still sit inside assets/ after symlinks resolve.
function safeSegments(rawPath: string): string[] {
  const rest = rawPath.slice("/assets/".length);
  const segs = rest.split("/").map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return fail(400, "bad_path", "malformed path");
    }
  });
  if (segs.length < 2 || segs.some((s) => s === "" || s === "." || s === ".." || s.includes("\0") || s.includes("\\") || s.includes("/"))) {
    return fail(400, "bad_path", "not an asset path");
  }
  return segs;
}

// A single-range request only (`bytes=start-end`, `bytes=start-`, `bytes=-suffix`); a list or a malformed header is ignored
// and served in full, same as a browser falling back when a server does not understand it.
function parseRange(header: string | null, size: number): { start: number; end: number } | "unsatisfiable" | null {
  if (!header || size === 0) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Number(m[2]);
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= size || start > end) return "unsatisfiable";
  return { start, end: Math.min(end, size - 1) };
}

export const routes: Route[] = [
  {
    method: "GET",
    pattern: "/assets/*path",
    handler: ({ d, req, rawPath }) => {
      const root = assetsDir(d.paths);
      const full = resolve(root, ...safeSegments(rawPath));
      if (!full.startsWith(root + sep)) return fail(400, "bad_path", "not an asset path");
      let st;
      let real;
      try {
        st = statSync(full);
        real = realpathSync(full);
      } catch {
        return fail(404, "not_found", "no such asset");
      }
      if (!st.isFile()) return fail(404, "not_found", "no such asset");
      if (!real.startsWith(realpathSync(root) + sep)) return fail(400, "bad_path", "not an asset path");
      const etag = `W/"${st.size}-${Math.round(st.mtimeMs)}"`;
      const headers: Record<string, string> = { etag, "cache-control": "private, no-cache", "content-security-policy": ASSET_CSP, "accept-ranges": "bytes" };
      if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
      const file = Bun.file(real);
      const type = file.type || "application/octet-stream";
      // Video needs Range to seek and, in some browsers, to autoplay at all; everything else ignores the header.
      const range = parseRange(req.headers.get("range"), st.size);
      if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${st.size}` } });
      if (range) {
        const { start, end } = range;
        return new Response(file.slice(start, end + 1), {
          status: 206,
          headers: { ...headers, "content-type": type, "content-range": `bytes ${start}-${end}/${st.size}`, "content-length": String(end - start + 1) },
        });
      }
      return new Response(file, { headers: { ...headers, "content-type": type } });
    },
  },
];
