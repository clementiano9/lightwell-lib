// @dr DR-13
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDaemonProcess, type DaemonProc } from "../daemon-helpers.ts";
import { sandbox, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
let td: DaemonProc;
let stubDir: string;
let secLog: string;
let keyFlag: string;

// Stands in for `security`: records every call, and tracks whether a Keychain item "exists" with a flag file, so
// the route's add/delete/find lifecycle can be exercised without touching the real Keychain.
beforeAll(async () => {
  sb = sandbox();
  stubDir = mktemp();
  secLog = join(stubDir, "security.log");
  keyFlag = join(stubDir, "key.flag");
  writeFileSync(
    join(stubDir, "security"),
    `#!/bin/sh\necho "$@" >> "${secLog}"\ncase "$1" in\n  add-generic-password) echo saved > "${keyFlag}"; exit 0 ;;\n  delete-generic-password) rm -f "${keyFlag}"; exit 0 ;;\n  find-generic-password) if [ -f "${keyFlag}" ]; then echo "stub-secret-key"; exit 0; else exit 1; fi ;;\n  *) exit 1 ;;\nesac\n`,
  );
  chmodSync(join(stubDir, "security"), 0o755);
  td = await startDaemonProcess(sb, { PATH: `${stubDir}:${process.env.PATH}`, ANTHROPIC_API_KEY: "" });
});
afterAll(async () => {
  await td.stop();
  sb.cleanup();
  rmSync(stubDir, { recursive: true, force: true });
});

function mktemp(): string {
  return mkdtempSync(join(tmpdir(), "lw-sec-stub-"));
}

describe("PATCH /api/config/cloud", () => {
  test("turns cloud on, writes config.json, and the daemon's own config() picks it up", async () => {
    const r = await td.send("PATCH", "/api/config/cloud", { enabled: true });
    expect(r.status).toBe(200);
    expect(r.json().cloud).toEqual({ enabled: true, auto: false, model: null, provider: "cli", has_key: false });
    const written = JSON.parse(readFileSync(join(sb.state, "config.json"), "utf8"));
    expect(written.cloud).toEqual({ enabled: true });

    const doc = await td.get("/api/doctor");
    expect(doc.json().config.cloud).toEqual({ enabled: true, auto: false, model: null, provider: "cli", has_key: false });
  });

  test("switches provider without disturbing enabled, merging into the same file", async () => {
    const r = await td.send("PATCH", "/api/config/cloud", { provider: "api" });
    expect(r.status).toBe(200);
    expect(r.json().cloud).toMatchObject({ enabled: true, provider: "api" });
    const written = JSON.parse(readFileSync(join(sb.state, "config.json"), "utf8"));
    expect(written.cloud).toEqual({ enabled: true, provider: "api" });
  });

  test("the every-new-image switch is saved beside the others", async () => {
    const r = await td.send("PATCH", "/api/config/cloud", { auto: true });
    expect(r.json().cloud).toMatchObject({ enabled: true, auto: true, provider: "api" });
    expect((await td.send("PATCH", "/api/config/cloud", { auto: "yes" })).status).toBe(400);
  });

  test("saving a key writes to the Keychain (never to config.json) and has_key flips on", async () => {
    const r = await td.send("PATCH", "/api/config/cloud", { api_key: "sk-ant-test-key" });
    expect(r.status).toBe(200);
    expect(r.json().cloud.has_key).toBe(true);
    expect(readFileSync(secLog, "utf8")).toContain("add-generic-password");
    const written = JSON.parse(readFileSync(join(sb.state, "config.json"), "utf8"));
    expect(JSON.stringify(written)).not.toContain("sk-ant-test-key");
  });

  test("an empty key removes it from the Keychain and has_key flips off", async () => {
    const r = await td.send("PATCH", "/api/config/cloud", { api_key: "" });
    expect(r.status).toBe(200);
    expect(r.json().cloud.has_key).toBe(false);
    expect(readFileSync(secLog, "utf8")).toContain("delete-generic-password");
  });

  test("the sweep day and the let-go time are saved beside the rest, and only real choices are taken", async () => {
    const patch = (body: unknown) => td.send("PATCH", "/api/config/library", body);
    const answer = async (body: unknown): Promise<unknown> => (await patch(body)).json();
    expect(await answer({ sweep_weekday: 3 })).toEqual({ sweep_weekday: 3, letgo_days: 30 });
    expect(await answer({ letgo_days: 90 })).toEqual({ sweep_weekday: 3, letgo_days: 90 });
    const saved = JSON.parse(readFileSync(join(sb.state, "config.json"), "utf8"));
    expect(saved).toMatchObject({ sweep_weekday: 3, letgo_days: 90, cloud: { enabled: true } });
    for (const bad of [{ sweep_weekday: 7 }, { sweep_weekday: "3" }, { letgo_days: 8 }, { nope: 1 }]) expect((await patch(bad)).status).toBe(400);
  });

  test("rejects a bad provider, a wrong-typed enabled, and an unknown field", async () => {
    expect((await td.send("PATCH", "/api/config/cloud", { provider: "bedrock" })).status).toBe(400);
    expect((await td.send("PATCH", "/api/config/cloud", { enabled: "yes" })).status).toBe(400);
    expect((await td.send("PATCH", "/api/config/cloud", { model: "haiku" })).status).toBe(400);
    expect(existsSync(keyFlag)).toBe(false); // none of the rejected calls reached the Keychain
  });
});
