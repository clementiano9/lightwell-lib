import { createHash } from "node:crypto";

// What a browser sees without the cookie. It cannot load the app's files (they need the cookie too), so it carries its own small style.
const STYLE = `
:root{color-scheme:light dark;--paper:#F1E6DF;--ink:#2C2624;--ink2:#5F5450;--pencil:#4A5A6A}
@media (prefers-color-scheme:dark){:root{--paper:#231F1C;--ink:#EDE4D6;--ink2:#B9AE9F;--pencil:#A9B6C2}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:15px/23px "Commissioner",-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:520px;margin:18vh auto 0;padding:0 24px}
h1{margin:0 0 12px;font:300 40px/44px "Newsreader","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;text-wrap:balance}
p{margin:0 0 16px}
.note{font:italic 400 17px/26px "Newsreader","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;color:var(--pencil);margin-bottom:32px}
.line{color:var(--ink2)}
code{font:inherit;color:var(--ink)}
`;

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lightwell</title>
<style>${STYLE}</style>
</head>
<body>
<main data-view="unauthorized">
<h1>This window has no key.</h1>
<p class="note">Lightwell opens from a link only this Mac knows.</p>
<p class="line">Run <code>taste open</code> in a terminal and the table opens signed in.</p>
</main>
</body>
</html>
`;

const CSP = `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; frame-ancestors 'none'`;

export function gatePage(head = false): Response {
  return new Response(head ? null : HTML, {
    status: 401,
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": CSP, "cache-control": "no-store" },
  });
}

// A browser navigation, not an API call: the app and the pages around it, never /api or /assets.
export function wantsPage(req: Request, rawPath: string): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (!(req.headers.get("accept") ?? "").includes("text/html")) return false;
  return !rawPath.startsWith("/api/") && !rawPath.startsWith("/assets/");
}
