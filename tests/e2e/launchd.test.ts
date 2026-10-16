// @dr DR-26
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderPlist } from "../../src/daemon/launchd.ts";
import { freePort, raw } from "../daemon-helpers.ts";
import { sandbox, taste, type Sandbox } from "../helpers.ts";

const LABEL = "com.lightwell.daemon.test";
const live = process.platform === "darwin" && !!Bun.which("launchctl");
const uid = process.getuid?.() ?? 501;
const printJob = () => Bun.spawnSync(["launchctl", "print", `gui/${uid}/${LABEL}`], { stdout: "pipe", stderr: "pipe" });

let sb: Sandbox;
let port = 0;
let plistDir = "";

beforeAll(async () => {
  sb = sandbox();
  port = await freePort();
  plistDir = join(sb.state, "LaunchAgents");
  mkdirSync(plistDir, { recursive: true });
});

afterAll(async () => {
  if (live) await taste(sb, ["daemon", "uninstall", "--label", LABEL, "--plist-dir", plistDir], { env: { TASTE_PORT: String(port) } });
  sb.cleanup();
});

describe("launchd job", () => {
  test("the plist carries the settings the plan requires", () => {
    const text = renderPlist({ label: LABEL, program: ["/x/taste", "daemon", "run"], env: { TASTE_HOME: "/a&b", PATH: "/usr/bin" }, logFile: "/logs/daemon.log" });
    for (const needle of ["<key>RunAtLoad</key>", "<key>KeepAlive</key>", "<key>ProcessType</key>\n  <string>Background</string>", "<key>LowPriorityIO</key>", "<key>StandardOutPath</key>\n  <string>/logs/daemon.log</string>"]) {
      expect(text).toContain(needle);
    }
    expect(text).toContain("<key>TASTE_HOME</key>\n    <string>/a&amp;b</string>");
    expect(text).toContain("<string>daemon</string>");
  });

  test.skipIf(!live)("install starts a running job that serves /health, uninstall removes it", async () => {
    const env = { TASTE_PORT: String(port) };
    expect(sb.env.TASTE_DAEMON_LABEL).toBe(LABEL);
    const inst = await taste(sb, ["daemon", "install", "--label", LABEL, "--plist-dir", plistDir], { env });
    expect(inst.code).toBe(0);
    const plist = join(plistDir, `${LABEL}.plist`);
    expect(existsSync(plist)).toBe(true);
    const plistText = readFileSync(plist, "utf8");
    expect(plistText).toContain(`<key>TASTE_PORT</key>\n    <string>${port}</string>`);
    expect(plistText).toContain(`<key>TASTE_HOME</key>\n    <string>${sb.home}</string>`);
    expect(plistText).toContain(join(sb.logs, "daemon.log"));

    let ok = false;
    for (let i = 0; i < 100 && !ok; i++) {
      try {
        ok = (await raw(port, { path: "/health" })).json().ok === true;
      } catch {
        await Bun.sleep(150);
      }
    }
    expect(ok).toBe(true);
    expect(printJob().stdout.toString()).toContain("state = running");

    // Uninstall needs no folder: install remembered where it wrote the plist.
    const un = await taste(sb, ["daemon", "uninstall", "--label", LABEL], { env });
    expect(un.code).toBe(0);
    expect(printJob().exitCode).not.toBe(0);
    expect(existsSync(plist)).toBe(false);
    expect(existsSync(join(sb.state, "launchd-installs.json"))).toBe(false);
  }, 40_000);
});
