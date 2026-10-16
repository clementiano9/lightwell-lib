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
      const headers: Record<string, string> = { etag, "cache-control": "private, no-cache", "content-security-policy": ASSET_CSP };
      if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
      const file = Bun.file(real);
      return new Response(file, { headers: { ...headers, "content-type": file.type || "application/octet-stream" } });
    },
  },
];
