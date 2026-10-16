// @dr DR-26
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { apiFor, raw, startDaemonProcess, type DaemonProc } from "../daemon-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
let dm: DaemonProc;

beforeAll(async () => {
  sb = sandbox();
  dm = await startDaemonProcess(sb);
});
afterAll(async () => {
  await dm.stop();
  sb.cleanup();
});

const json = { "content-type": "application/json" };

describe("daemon access control", () => {
  test("no token is 401, a wrong token is 401, the right token is 200", async () => {
    expect((await raw(dm.port, { path: "/api/clips" })).status).toBe(401);
    expect((await raw(dm.port, { path: "/api/clips", headers: { authorization: "Bearer nope" } })).status).toBe(401);
    expect((await dm.get("/api/clips")).status).toBe(200);
  });

  test("a foreign Host header is 421 even with a valid token, localhost is fine", async () => {
    const bearer = { authorization: `Bearer ${dm.token}` };
    expect((await raw(dm.port, { path: "/api/clips", headers: { ...bearer, host: `evil.example:${dm.port}` } })).status).toBe(421);
    expect((await raw(dm.port, { path: "/api/clips", headers: { ...bearer, host: `127.0.0.1:${dm.port + 1}` } })).status).toBe(421);
    expect((await raw(dm.port, { path: "/health", headers: { host: "evil.example" } })).status).toBe(421);
    expect((await raw(dm.port, { path: "/api/clips", headers: { ...bearer, host: `localhost:${dm.port}` } })).status).toBe(200);
  });

  test("mutating requests need X-Lightwell and a same-origin or absent Origin", async () => {
    const bearer = { authorization: `Bearer ${dm.token}`, ...json };
    const body = JSON.stringify({ kind: "text", text: "access control check" });
    expect((await raw(dm.port, { method: "POST", path: "/api/clips", headers: bearer, body })).status).toBe(403);
    expect((await raw(dm.port, { method: "POST", path: "/api/clips", headers: { ...bearer, "x-lightwell": "1", origin: "https://evil.example" }, body })).status).toBe(403);
    const ok = await raw(dm.port, { method: "POST", path: "/api/clips", headers: { ...bearer, "x-lightwell": "1", origin: `http://127.0.0.1:${dm.port}` }, body });
    expect(ok.status).toBe(202);
    expect((await raw(dm.port, { method: "POST", path: "/api/clips", headers: { ...bearer, "x-lightwell": "1", "sec-fetch-site": "cross-site" }, body })).status).toBe(403);
  });

  test("/health needs no token; /auth hands the token to a cookie and redirects", async () => {
    const h = await raw(dm.port, { path: "/health" });
    expect(h.status).toBe(200);
    expect(h.json().ok).toBe(true);
    expect(await raw(dm.port, { path: "/auth?t=wrong" })).toMatchObject({ status: 401 });
    const a = await raw(dm.port, { path: `/auth?t=${dm.token}` });
    expect(a.status).toBe(302);
    expect(a.headers.location).toBe("/");
    const cookie = String(a.headers["set-cookie"]);
    expect(cookie).toMatch(/^lw=[0-9a-f]{64}; HttpOnly; SameSite=Strict; Path=\//);
    expect(cookie).not.toContain(dm.token);
    const pair = cookie.split(";")[0]!;
    expect((await raw(dm.port, { path: "/api/clips", headers: { cookie: pair } })).status).toBe(200);
    expect((await raw(dm.port, { method: "POST", path: "/api/clips", headers: { cookie: pair, ...json }, body: "{}" })).status).toBe(403);
    expect((await raw(dm.port, { path: "/api/clips", headers: { cookie: "lw=bogus" } })).status).toBe(401);
  });

  test("the token file is mode 600 and the socket is loopback only", () => {
    expect((statSync(join(sb.state, "token")).mode & 0o777).toString(8)).toBe("600");
    const p = Bun.spawnSync(["lsof", "-nP", `-iTCP:${dm.port}`, "-sTCP:LISTEN"], { stdout: "pipe", stderr: "ignore" });
    const lines = p.stdout.toString().split("\n").filter((l) => l.includes("LISTEN"));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).toContain("127.0.0.1:");
  });

  test("no CORS headers are ever sent", async () => {
    const r = await dm.get("/api/clips", { origin: `http://127.0.0.1:${dm.port}` });
    expect(Object.keys(r.headers).some((k) => k.startsWith("access-control-"))).toBe(false);
  });

  test("unknown routes and methods answer after authentication, not before", async () => {
    expect((await raw(dm.port, { path: "/api/nothing" })).status).toBe(401);
    expect((await dm.get("/api/nothing")).status).toBe(404);
    expect((await dm.send("PUT", "/api/clips", {})).status).toBe(405);
  });

  test("rotating the token takes effect without a restart", async () => {
    const old = dm.token;
    const r = await taste(sb, ["daemon", "rotate-token"]);
    expect(r.code).toBe(0);
    expect((await apiFor(dm.port, old).get("/api/clips")).status).toBe(401);
    const fresh = (await Bun.file(join(sb.state, "token")).text()).trim();
    expect(fresh).not.toBe(old);
    expect((await apiFor(dm.port, fresh).get("/api/clips")).status).toBe(200);
  });

  test("a second daemon for the same state folder refuses to start, and SIGTERM cleans up", async () => {
    const second = await taste(sb, ["daemon", "run"], { env: { TASTE_PORT: String(dm.port + 7) } });
    expect(second.code).toBe(7);
    expect(second.stderr).toContain("already running");
    expect(existsSync(join(sb.state, "daemon.json"))).toBe(true);
    await dm.stop();
    expect(existsSync(join(sb.state, "daemon.json"))).toBe(false);
    dm = await startDaemonProcess(sb);
  });
});
