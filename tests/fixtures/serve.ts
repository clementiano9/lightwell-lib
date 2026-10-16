// Local web server for URL tests: pages from tests/fixtures/pages, /img.png, and a few misbehaving routes.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const FIX = resolve(import.meta.dir);

export interface FixtureServer {
  url: string;
  hits: string[];
  stop(): void;
}

export function startFixtureServer(): FixtureServer {
  const hits: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const path = new URL(req.url).pathname;
      hits.push(path);
      if (path === "/og.html" || path === "/no-og.html") {
        return new Response(readFileSync(join(FIX, "pages", path.slice(1))), { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      if (path === "/img.png") return new Response(readFileSync(join(FIX, "images", "dusk-grain.png")), { headers: { "content-type": "image/png" } });
      if (path === "/big.html") return new Response("<html><body>" + "x".repeat(6 * 1024 * 1024) + "</body></html>", { headers: { "content-type": "text/html" } });
      if (path === "/slow.html") return new Promise<Response>(() => {});
      return new Response("not here", { status: 404 });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, hits, stop: () => server.stop(true) };
}
