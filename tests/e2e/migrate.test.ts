import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { undoChanges } from "../../src/install/migrate.ts";
import { canon, copyFixtureHome, copyProject, entries, FAKE_BIN, readJson, runInstall, tree } from "../harness-helpers.ts";

const AGENT = "com.lightwell.agent.test";
const DAEMON = "com.lightwell.daemon.test";

let sb: Sandbox;
let domain: string;
let proj: string;
beforeEach(() => {
  sb = sandbox();
  domain = `com.lightwell.test.migrate.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
});
afterEach(() => {
  Bun.spawnSync(["defaults", "delete", domain], { stdout: "ignore", stderr: "ignore" });
  rmSync(join(homedir(), "Library", "Preferences", `${domain}.plist`), { force: true });
  sb.cleanup();
});

const shim = () => join(sb.fakeHome, ".local", "bin", "taste");
const appPath = () => join(sb.root, "apps", "Lightwell.app");
const appBin = () => join(appPath(), "Contents", "MacOS", "taste");
const launchAgents = () => join(sb.fakeHome, "Library", "LaunchAgents");
const agentApp = () => join(sb.fakeHome, "Applications", "Lightwell Agent.app");
const log = () => (existsSync(join(sb.root, "launchctl.log")) ? readFileSync(join(sb.root, "launchctl.log"), "utf8").trim().split("\n") : []);
const loaded = (label: string) => existsSync(join(sb.root, "loaded", label));
const defaultsRead = (): string | null => {
  const p = Bun.spawnSync(["defaults", "read", domain, "location"], { stdout: "pipe", stderr: "pipe" });
  return p.exitCode === 0 ? p.stdout.toString().trim() : null;
};

function installApp(): void {
  mkdirSync(join(appPath(), "Contents", "MacOS"), { recursive: true });
  writeFileSync(appBin(), '#!/bin/sh\necho "app:$*"\n', { mode: 0o755 });
  chmodSync(appBin(), 0o755);
}

function stubLaunchctl(): string {
  const stub = join(sb.root, "launchctl-stub.sh");
  mkdirSync(join(sb.root, "loaded"), { recursive: true });
  writeFileSync(
    stub,
    `#!/bin/sh
R='${sb.root}'
echo "$@" >> "$R/launchctl.log"
case "$1" in
  print) [ -f "$R/loaded/\${2##*/}" ]; exit $? ;;
  bootout) [ -f "$R/stuck" ] && exit 0; rm -f "$R/loaded/\${2##*/}"; exit 0 ;;
  bootstrap) touch "$R/loaded/$(basename "$3" .plist)"; exit 0 ;;
esac
exit 0
`,
    { mode: 0o755 },
  );
  return stub;
}

const run = (args: string[], env: Record<string, string> = {}) =>
  taste(sb, args, { env: { TASTE_DEFAULTS_DOMAIN: domain, TASTE_LAUNCHCTL: join(sb.root, "launchctl-stub.sh"), ...env } });
const migrate = (mode: string, extra: string[] = [], env: Record<string, string> = {}) =>
  run(["migrate", "legacy", mode, "--home", sb.fakeHome, "--app", appPath(), "--daemon-label", DAEMON, "--agent-label", AGENT, ...extra].filter((a) => a !== ""), env);

// The machine as it is before Lightwell.app: the owner's own config files, a hook install that points straight at a binary,
// a Chrome host, a Raycast script, and the two LaunchAgents with the old agent app and a changed screenshot folder.
async function legacyWorld(opts: { everything?: boolean } = {}): Promise<void> {
  stubLaunchctl();
  installApp();
  copyFixtureHome(sb);
  proj = copyProject(sb, "claude-noimport");
  const direct = ["--mcp-mode", "direct"];
  for (const t of ["claude", "codex"]) expect((await runInstall(sb, t, direct)).code).toBe(0);
  if (opts.everything) for (const t of ["gemini", "cursor"]) expect((await runInstall(sb, t, direct)).code).toBe(0);
  expect((await runInstall(sb, "agents-md", ["--project", proj])).code).toBe(0);
  for (const t of ["chrome", "raycast"]) expect((await taste(sb, ["install", t, "--home", sb.fakeHome, "--bin", FAKE_BIN])).code).toBe(0);

  mkdirSync(launchAgents(), { recursive: true });
  const agentPlist = join(launchAgents(), `${AGENT}.plist`);
  const daemonPlist = join(launchAgents(), `${DAEMON}.plist`);
  writeFileSync(agentPlist, "<plist>agent</plist>\n");
  writeFileSync(daemonPlist, "<plist>daemon</plist>\n");
  mkdirSync(join(agentApp(), "Contents", "MacOS"), { recursive: true });
  writeFileSync(join(agentApp(), "Contents", "MacOS", "lightwell-agent"), "agent binary\n", { mode: 0o755 });
  Bun.spawnSync(["defaults", "write", domain, "location", join(sb.home, "inbox")]);
  const storeFile = join(sb.state, "install-capture.json");
  const store = readJson(storeFile);
  store.installs[`hotkey:${sb.fakeHome}`] = {
    home: sb.fakeHome,
    bin: FAKE_BIN,
    installed_at: "2026-10-01T10:00:00.000Z",
    files: [{ path: agentPlist, created_file: true, backup: null }],
    dirs: [],
    app: agentApp(),
    launchd: { label: AGENT, plist: agentPlist, loaded: true },
    defaults: { domain, key: "location", old: "/tmp/old-shots" },
  };
  writeFileSync(storeFile, JSON.stringify(store, null, 2) + "\n");
  writeFileSync(join(sb.state, "launchd-installs.json"), JSON.stringify({ [DAEMON]: daemonPlist }, null, 1) + "\n");
  mkdirSync(join(sb.root, "loaded"), { recursive: true });
  for (const l of [AGENT, DAEMON]) writeFileSync(join(sb.root, "loaded", l), "");
}

const world = () => ({ home: tree(sb.fakeHome), homeEntries: entries(sb.fakeHome), state: tree(sb.state), stateEntries: entries(sb.state), defaults: defaultsRead(), loaded: [loaded(AGENT), loaded(DAEMON)] });

describe("taste migrate legacy --dry-run", () => {
  test("writes nothing and calls no launchctl action", async () => {
    await legacyWorld();
    const before = world();
    const r = await migrate("--dry-run", ["--json"]);
    expect(r.code).toBe(0);
    const j = r.json<any>();
    expect(j).toMatchObject({ action: "migrate", dry_run: true, app_bin: appBin() });
    expect(j.steps.every((s: any) => s.status === "would" || s.step === "check")).toBe(true);
    expect(j.steps.map((s: any) => s.step)).toEqual(expect.arrayContaining([`boot out ${AGENT}`, `boot out ${DAEMON}`, `move ${AGENT}.plist`, "move Lightwell Agent.app", "restore screenshot location", "point the shim", "re-run install claude"]));
    expect(world()).toEqual(before);
    expect(log().filter((l) => !l.startsWith("print"))).toEqual([]);
  });

  test("is the default when no mode flag is given", async () => {
    await legacyWorld();
    const before = world();
    const r = await migrate("", []);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("dry run: nothing was written");
    expect(world()).toEqual(before);
  });

  test("two modes at once, an unknown subcommand and a missing app are refused before anything is written", async () => {
    await legacyWorld();
    const before = world();
    expect((await migrate("--apply", ["--dry-run"])).code).toBe(2);
    expect((await run(["migrate", "everything", "--home", sb.fakeHome])).code).toBe(2);
    const noApp = await migrate("--apply", ["--app", join(sb.root, "missing", "Lightwell.app")]);
    expect(noApp.code).toBe(3);
    expect(noApp.stderr).toContain("Lightwell.app is not at");
    expect(world()).toEqual(before);
  });
});

describe("taste migrate legacy --apply", () => {
  test("does each step in order and leaves a working world", async () => {
    await legacyWorld();
    const r = await migrate("--apply", ["--json"]);
    expect(r.code).toBe(0);
    const j = r.json<any>();
    expect(j.steps.map((s: any) => s.step)).toEqual([
      "check",
      "back up",
      `boot out ${AGENT}`,
      `boot out ${DAEMON}`,
      `move ${AGENT}.plist`,
      `move ${DAEMON}.plist`,
      "move Lightwell Agent.app",
      "restore screenshot location",
      "forget legacy install records",
      "point the shim",
      "re-run install claude",
      "re-run install codex",
      `re-run install agents-md ${proj}`,
      "re-run install chrome",
      "re-run install raycast",
    ]);
    expect(j.steps.every((s: any) => s.status === "done" || s.status === "skipped")).toBe(true);

    expect(log().filter((l) => l.startsWith("bootout"))).toEqual([`bootout gui/${process.getuid!()}/${AGENT}`, `bootout gui/${process.getuid!()}/${DAEMON}`]);
    expect([loaded(AGENT), loaded(DAEMON)]).toEqual([false, false]);
    const backup = j.backup_dir as string;
    expect(readFileSync(join(backup, "launchd", `${AGENT}.plist`), "utf8")).toBe("<plist>agent</plist>\n");
    expect(readFileSync(join(backup, "launchd", `${DAEMON}.plist`), "utf8")).toBe("<plist>daemon</plist>\n");
    expect(readFileSync(join(backup, "apps", "Lightwell Agent.app", "Contents", "MacOS", "lightwell-agent"), "utf8")).toBe("agent binary\n");
    expect(existsSync(join(launchAgents(), `${AGENT}.plist`))).toBe(false);
    expect(existsSync(join(launchAgents(), `${DAEMON}.plist`))).toBe(false);
    expect(existsSync(agentApp())).toBe(false);
    expect(defaultsRead()).toBe("/tmp/old-shots");

    expect(readFileSync(shim(), "utf8")).toContain(appBin());
    expect((await Bun.$`${shim()} list`.text()).trim()).toBe("app:list");
    const settings = readFileSync(join(sb.fakeHome, ".claude", "settings.json"), "utf8");
    expect(settings).toContain(`${shim()} hook claude-prompt`);
    expect(settings).not.toContain(FAKE_BIN);
    expect(readFileSync(join(sb.fakeHome, ".codex", "hooks.json"), "utf8")).toContain(`${shim()} hook codex-prompt`);
    expect(readJson(join(sb.fakeHome, ".claude.json")).mcpServers.lightwell.command).toBe(shim());
    expect(readFileSync(join(sb.fakeHome, ".local", "bin", "taste-native-host"), "utf8")).toContain(shim());
    expect(readFileSync(join(sb.state, "raycast", "keep-in-lightwell.sh"), "utf8")).toContain(shim());
    const store = readJson(join(sb.state, "install-capture.json")).installs;
    expect(Object.keys(store).sort()).toEqual([`chrome:${sb.fakeHome}`, `raycast:${sb.fakeHome}`, `shim:${sb.fakeHome}`]);
    expect(existsSync(join(sb.state, "launchd-installs.json"))).toBe(false);
  });

  test("re-runs install only for integrations that were already installed", async () => {
    await legacyWorld();
    const others = () => ({ gemini: tree(join(sb.fakeHome, ".gemini")), cursor: tree(join(sb.fakeHome, ".cursor")) });
    const before = others();
    expect((await migrate("--apply")).code).toBe(0);
    expect(others()).toEqual(before);
    expect(JSON.stringify(before)).not.toContain("lightwell");
  });

  test("a second run finds nothing to do and makes no new backup", async () => {
    await legacyWorld();
    await migrate("--apply");
    const backups = readdirSync(join(sb.state, "backups"));
    const before = world();
    const again = await migrate("--apply", ["--json"]);
    expect(again.code).toBe(0);
    expect(again.json<any>().steps).toEqual([{ step: "check", status: "skipped", detail: expect.stringContaining("nothing to migrate") }]);
    expect(readdirSync(join(sb.state, "backups"))).toEqual(backups);
    expect(world()).toEqual(before);
  });

  test("never calls launchctl for a home that is not the owner's unless a stub is given", async () => {
    await legacyWorld();
    const dir = join(sb.root, "pathbin");
    mkdirSync(dir);
    writeFileSync(join(dir, "launchctl"), `#!/bin/sh\necho "$@" >> '${sb.root}/real-launchctl.log'\nexit 0\n`, { mode: 0o755 });
    const r = await taste(sb, ["migrate", "legacy", "--apply", "--home", sb.fakeHome, "--app", appPath(), "--daemon-label", DAEMON, "--agent-label", AGENT], { env: { TASTE_DEFAULTS_DOMAIN: domain, PATH: `${dir}:${process.env.PATH}` } });
    expect(r.code).toBe(0);
    expect(existsSync(join(sb.root, "real-launchctl.log"))).toBe(false);
    expect(log()).toEqual([]);
  });

  test("a failure part way rolls everything back", async () => {
    await legacyWorld();
    const before = world();
    writeFileSync(join(sb.root, "stuck"), "");
    const r = await migrate("--apply");
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain("rolled back");
    expect(world()).toEqual(before);
    expect(log().filter((l) => l.startsWith("bootstrap"))).toEqual([]);
  }, 20_000);
});

describe("an explicit --app wins", () => {
  test("another installed app, named by LIGHTWELL_APP, does not replace the one given with --app", async () => {
    await legacyWorld();
    const other = join(sb.root, "other", "Lightwell.app", "Contents", "MacOS");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "taste"), "#!/bin/sh\necho other\n", { mode: 0o755 });
    const r = await migrate("--apply", [], { LIGHTWELL_APP: join(sb.root, "other", "Lightwell.app") });
    expect(r.code).toBe(0);
    expect(readFileSync(shim(), "utf8")).toContain(appBin());
    expect(readFileSync(shim(), "utf8")).not.toContain(join(other, "taste"));
  });
});

describe("undoChanges", () => {
  test("removes an edited entry that did not exist before, but keeps entries the owner added next to it", () => {
    const before = { mcpServers: { memory: { command: "npx" } } };
    const after = { mcpServers: { memory: { command: "npx" }, lightwell: { command: "/x/shim", args: ["mcp"] } } };
    const now = { mcpServers: { memory: { command: "npx" }, lightwell: { command: "/x/shim", args: ["mcp", "--more"] }, mine: { command: "m" } }, extra: 1 };
    expect(undoChanges(before, after, now, ["/x/shim"])).toEqual({ mcpServers: { memory: { command: "npx" }, mine: { command: "m" } }, extra: 1 });
  });

  test("puts an edited command back to the old path and keeps the rest of the edit", () => {
    const before = { hooks: [{ hooks: [{ command: "/old/taste hook a", timeout: 5 }] }] };
    const after = { hooks: [{ hooks: [{ command: "/x/shim hook a", timeout: 5 }] }] };
    const now = { hooks: [{ hooks: [{ command: "/x/shim hook a --flag", timeout: 9 }, { command: "other" }] }, { hooks: [{ command: "user" }] }] };
    expect(undoChanges(before, after, now, ["/x/shim"])).toEqual({ hooks: [{ hooks: [{ command: "/old/taste hook a --flag", timeout: 9 }, { command: "other" }] }, { hooks: [{ command: "user" }] }] });
  });
});

describe("taste migrate legacy --rollback", () => {
  test("apply then rollback leaves every file byte-identical, JSON included", async () => {
    await legacyWorld({ everything: true });
    const before = world();
    const jsonFiles = Object.keys(before.home).filter((f) => f.endsWith(".json")).concat();
    expect(jsonFiles.length).toBeGreaterThan(3);
    const canonBefore = jsonFiles.map((f) => canon(join(sb.fakeHome, f)));

    const applied = await migrate("--apply");
    expect(applied.code).toBe(0);
    expect(world()).not.toEqual(before);

    const back = await migrate("--rollback", ["--json"]);
    expect(back.code).toBe(0);
    expect(back.json<any>()).toMatchObject({ action: "rollback", failures: [] });
    const after = world();
    expect(after.home).toEqual(before.home);
    expect(after.homeEntries).toEqual(before.homeEntries);
    expect(after.state).toEqual(before.state);
    expect(after.stateEntries).toEqual(before.stateEntries);
    expect(after.defaults).toBe(before.defaults);
    expect(after.loaded).toEqual([true, true]);
    expect(jsonFiles.map((f) => canon(join(sb.fakeHome, f)))).toEqual(canonBefore);
    expect(log().filter((l) => l.startsWith("bootstrap")).map((l) => l.split("/").pop())).toEqual([`${DAEMON}.plist`, `${AGENT}.plist`]);
    expect(existsSync(shim())).toBe(false);
  });

  test("rollback puts the shim symlink back too", async () => {
    await legacyWorld();
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    Bun.spawnSync(["ln", "-s", FAKE_BIN, shim()]);
    const before = world();
    expect((await migrate("--apply")).code).toBe(0);
    expect(readFileSync(shim(), "utf8")).toContain("Lightwell shim");
    expect((await migrate("--rollback")).code).toBe(0);
    expect(readlinkTarget(shim())).toBe(FAKE_BIN);
    expect(world().state).toEqual(before.state);
  });

  test("with nothing to roll back it exits 3 and writes nothing", async () => {
    await legacyWorld();
    const before = world();
    expect((await migrate("--rollback")).code).toBe(3);
    expect(world()).toEqual(before);
  });
});


describe("a test run never reaches the owner's real jobs", () => {
  const pathStub = () => {
    const dir = join(sb.root, "pathbin");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "launchctl"), `#!/bin/sh\necho "$@" >> '${sb.root}/real-launchctl.log'\nexit 0\n`, { mode: 0o755 });
    return dir;
  };
  const noRealCall = () => expect(existsSync(join(sb.root, "real-launchctl.log"))).toBe(false);

  test("migrate and uninstall everything refuse, with exit 7, when TASTE_HOME or TASTE_STATE is set and --home is missing or the real home", async () => {
    await legacyWorld();
    const before = world();
    const env = { PATH: `${pathStub()}:${process.env.PATH}` };
    const real = userInfo().homedir;
    for (const args of [
      ["migrate", "legacy", "--apply", "--app", appPath()],
      ["migrate", "legacy", "--dry-run", "--app", appPath()],
      ["migrate", "legacy", "--apply", "--app", appPath(), "--home", real],
      ["migrate", "legacy", "--rollback"],
      ["uninstall", "everything", "--apply"],
      ["uninstall", "everything", "--dry-run", "--home", real],
    ]) {
      const r = await taste(sb, args, { env });
      expect({ args, code: r.code }).toEqual({ args, code: 7 });
      expect(r.stderr).toContain("TASTE_HOME or TASTE_STATE is set");
    }
    expect(world()).toEqual(before);
    noRealCall();
  });

  test("a spoofed $HOME does not hide the real home: an explicit --home of the real home is still refused", async () => {
    await legacyWorld();
    const before = world();
    const real = Bun.spawnSync(["/usr/bin/id", "-P"], { stdout: "pipe" }).stdout.toString().trim().split(":")[8]!;
    for (const args of [
      ["migrate", "legacy", "--apply", "--app", appPath(), "--home", real],
      ["uninstall", "everything", "--apply", "--home", real],
    ]) {
      const r = await taste(sb, args, { env: { HOME: sb.fakeHome, PATH: `${pathStub()}:${process.env.PATH}` } });
      expect({ args, code: r.code }).toEqual({ args, code: 7 });
    }
    expect(world()).toEqual(before);
    noRealCall();
  });

  test("a sandboxed run without label flags uses .test labels", async () => {
    await legacyWorld();
    const r = await run(["migrate", "legacy", "--apply", "--home", sb.fakeHome, "--app", appPath()], { TASTE_DAEMON_LABEL: "" });
    expect(r.code).toBe(0);
    const labels = log().filter((l) => l.startsWith("bootout")).map((l) => l.split("/").pop());
    expect(labels).toEqual([AGENT, DAEMON]);
  });

  test("uninstall hotkey and uninstall everything call launchctl only through the TASTE_LAUNCHCTL stub", async () => {
    await legacyWorld();
    const dir = pathStub();
    const noStub = await taste(sb, ["uninstall", "everything", "--apply", "--home", sb.fakeHome], { env: { PATH: `${dir}:${process.env.PATH}`, TASTE_DEFAULTS_DOMAIN: domain } });
    expect(noStub.code).toBe(0);
    noRealCall();
    expect(log()).toEqual([]);

    await legacyWorld();
    const withStub = await run(["uninstall", "everything", "--apply", "--home", sb.fakeHome], { PATH: `${dir}:${process.env.PATH}` });
    expect(withStub.code).toBe(0);
    noRealCall();
    expect(log().filter((l) => l.startsWith("bootout"))).toEqual([`bootout gui/${process.getuid!()}/${AGENT}`]);
  });
});

describe("rollback after the owner's files changed", () => {
  test("a file edited since is merged, not reset: only Lightwell's entries are undone, and the edited copy is kept", async () => {
    await legacyWorld();
    const claudeJson = join(sb.fakeHome, ".claude.json");
    const settings = join(sb.fakeHome, ".claude", "settings.json");
    const original = { claudeJson: readJson(claudeJson), settings: readJson(settings) };
    const codexBefore = tree(join(sb.fakeHome, ".codex"));
    expect((await migrate("--apply")).code).toBe(0);
    expect(readJson(claudeJson).mcpServers.lightwell.command).toBe(shim());

    const cj = readJson(claudeJson);
    cj.numStartups = 99;
    cj.projects["/work/new"] = { allowedTools: [], history: ["x"] };
    cj.mcpServers.added = { type: "stdio", command: "added-server", args: [] };
    writeFileSync(claudeJson, JSON.stringify(cj, null, 2) + "\n");
    const st = readJson(settings);
    st.model = "sonnet";
    st.hooks.Stop.push({ hooks: [{ type: "command", command: "/usr/local/bin/new-stop" }] });
    writeFileSync(settings, JSON.stringify(st, null, 2) + "\n");
    const editedCj = readFileSync(claudeJson, "utf8");

    const back = await migrate("--rollback", ["--json"]);
    expect(back.code).toBe(0);
    const j = back.json<any>();
    expect(j.merged_files.sort()).toEqual([claudeJson, settings].sort());
    expect(j.failures).toEqual([]);
    expect(j.restored_files).toEqual(expect.arrayContaining([join(sb.state, "install-manifest.json")]));

    const nowCj = readJson(claudeJson);
    expect(nowCj.numStartups).toBe(99);
    expect(nowCj.projects["/work/new"]).toBeDefined();
    expect(nowCj.mcpServers.added.command).toBe("added-server");
    expect(nowCj.mcpServers.lightwell).toEqual(original.claudeJson.mcpServers.lightwell);
    expect(nowCj.mcpServers.memory).toEqual(original.claudeJson.mcpServers.memory);

    const nowSettings = readJson(settings);
    expect(nowSettings.model).toBe("sonnet");
    expect(nowSettings.hooks.Stop.at(-1).hooks[0].command).toBe("/usr/local/bin/new-stop");
    expect({ ...nowSettings, model: "opus", hooks: { ...nowSettings.hooks, Stop: nowSettings.hooks.Stop.slice(0, -1) } }).toEqual(original.settings);
    expect(readFileSync(settings, "utf8")).not.toContain(shim());
    expect(tree(join(sb.fakeHome, ".codex"))).toEqual(codexBefore);

    expect(readFileSync(join(j.backup_dir, "current", claudeJson.replace(/^\//, "")), "utf8")).toBe(editedCj);
    expect(existsSync(shim())).toBe(false);
  });

  test("a Codex config.toml edited since is merged, and the copy of it is kept in the backup folder", async () => {
    await legacyWorld();
    const toml = join(sb.fakeHome, ".codex", "config.toml");
    const original = readFileSync(toml, "utf8");
    await migrate("--apply");
    expect(readFileSync(toml, "utf8")).toContain(shim());
    const trust = '\n[projects."/work/site"]\ntrust_level = "trusted"\n';
    writeFileSync(toml, readFileSync(toml, "utf8") + trust);
    const edited = readFileSync(toml, "utf8");

    const back = await migrate("--rollback", ["--json"]);
    expect(back.code).toBe(0);
    const j = back.json<any>();
    expect(existsSync(j.backup_dir)).toBe(true);
    expect(readFileSync(join(j.backup_dir, "current", toml.replace(/^\//, "")), "utf8")).toBe(edited);
    const now = readFileSync(toml, "utf8");
    expect(now).toContain('trust_level = "trusted"');
    expect(now).not.toContain(shim());
    expect(now).toBe(original + trust);
    expect(j.merged_files).toContain(toml);
    expect(j.notes.join(" ")).toContain(join(j.backup_dir, "current"));
  });

  test("a file that cannot be merged is put back, but its edited copy survives in the backup folder", async () => {
    await legacyWorld();
    const wrapper = join(sb.fakeHome, ".local", "bin", "taste-native-host");
    await migrate("--apply");
    writeFileSync(wrapper, readFileSync(wrapper, "utf8") + "# my own edit\n");
    const edited = readFileSync(wrapper, "utf8");
    const j = (await migrate("--rollback", ["--json"])).json<any>();
    expect(j.restored_files).toContain(wrapper);
    expect(readFileSync(wrapper, "utf8")).not.toContain("my own edit");
    expect(existsSync(j.backup_dir)).toBe(true);
    expect(readFileSync(join(j.backup_dir, "current", wrapper.replace(/^\//, "")), "utf8")).toBe(edited);
  });

  test("a hook entry of Lightwell's that the owner edited is still pointed back at the old binary", async () => {
    await legacyWorld();
    const settings = join(sb.fakeHome, ".claude", "settings.json");
    await migrate("--apply");
    const st = readJson(settings);
    const hook = st.hooks.UserPromptSubmit.flatMap((g: any) => g.hooks).find((h: any) => h.command.includes("hook claude-prompt"));
    hook.command += " --my-flag";
    hook.timeout = 99;
    writeFileSync(settings, JSON.stringify(st, null, 2) + "\n");

    const j = (await migrate("--rollback", ["--json"])).json<any>();
    expect(j.merged_files).toContain(settings);
    const text = readFileSync(settings, "utf8");
    expect(text).not.toContain(shim());
    const now = readJson(settings).hooks.UserPromptSubmit.flatMap((g: any) => g.hooks).find((h: any) => h.command.includes("hook claude-prompt"));
    expect(now).toMatchObject({ command: `${FAKE_BIN} hook claude-prompt --my-flag`, timeout: 99 });
  });

  test("a file nobody touched is still put back byte for byte, in the same run as a merged one", async () => {
    await legacyWorld();
    const before = world();
    await migrate("--apply");
    const claudeJson = join(sb.fakeHome, ".claude.json");
    const cj = readJson(claudeJson);
    cj.numStartups = 50;
    writeFileSync(claudeJson, JSON.stringify(cj, null, 2) + "\n");
    const back = (await migrate("--rollback", ["--json"])).json<any>();
    expect(back.merged_files).toEqual([claudeJson]);
    const after = tree(sb.fakeHome);
    for (const [f, text] of Object.entries(before.home)) if (f !== "/.claude.json") expect(after[f]).toBe(text);
    expect(readJson(claudeJson).numStartups).toBe(50);
  });

  test("rollback is refused, with exit 7, while Lightwell.app holds app.lock, and works once it has quit", async () => {
    await legacyWorld();
    const before = world();
    await migrate("--apply");
    const applied = world();
    writeFileSync(join(sb.state, "app.lock"), `${process.pid}\n`);
    const holder = Bun.spawn(["/usr/bin/perl", "-e", 'use Fcntl ":flock"; open(F, "+<", $ARGV[0]) or die; flock(F, LOCK_EX | LOCK_NB) or die; $| = 1; print "held\\n"; sleep 60;', join(sb.state, "app.lock")], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    await (holder.stdout as ReadableStream<Uint8Array>).getReader().read();
    const r = await migrate("--rollback");
    holder.kill("SIGKILL");
    await holder.exited;
    expect(r.code).toBe(7);
    expect(r.stderr).toContain("Lightwell.app is running");
    expect(world().home).toEqual(applied.home);
    rmSync(join(sb.state, "app.lock"));
    expect((await migrate("--rollback")).code).toBe(0);
    expect(world().home).toEqual(before.home);
  });
});

const readlinkTarget = (p: string): string => Bun.spawnSync(["readlink", p], { stdout: "pipe" }).stdout.toString().trim();

describe("taste uninstall everything", () => {
  const everything = (mode: string[]) => run(["uninstall", "everything", "--home", sb.fakeHome, ...mode]);

  async function installedWorld(): Promise<void> {
    proj = copyProject(sb, "none");
    expect((await taste(sb, ["install", "all", "--home", sb.fakeHome, "--mcp-mode", "direct", "--project", proj, "--bin", FAKE_BIN])).code).toBe(0);
    expect((await taste(sb, ["install", "shim", "--home", sb.fakeHome, "--target", FAKE_BIN])).code).toBe(0);
    for (const t of ["chrome", "raycast"]) expect((await taste(sb, ["install", t, "--home", sb.fakeHome])).code).toBe(0);
  }

  test("needs --dry-run or --apply", async () => {
    await installedWorld();
    expect((await everything([])).code).toBe(2);
    expect((await everything(["--dry-run", "--apply"])).code).toBe(2);
  });

  test("--dry-run writes nothing", async () => {
    await installedWorld();
    const before = { home: tree(sb.fakeHome), state: tree(sb.state), entries: entries(sb.fakeHome) };
    const r = await everything(["--dry-run"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("dry run");
    expect({ home: tree(sb.fakeHome), state: tree(sb.state), entries: entries(sb.fakeHome) }).toEqual(before);
  });

  test("--apply removes every harness entry, the AGENTS.md block, the capture clients and the shim", async () => {
    await installedWorld();
    const r = await everything(["--apply", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json<any>().items.map((i: any) => i.target)).toEqual(["claude", "codex", "gemini", "cursor", "agents-md", "chrome", "raycast", "shim"]);
    expect(entries(sb.fakeHome)).toEqual([]);
    expect(existsSync(join(proj, "AGENTS.md"))).toBe(false);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
  });

  test("it also clears a legacy hotkey and finder install, and other uninstall targets still work", async () => {
    await legacyWorld();
    const r = await everything(["--apply", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json<any>().items.map((i: any) => i.target)).toEqual(expect.arrayContaining(["hotkey", "chrome", "raycast"]));
    expect(existsSync(agentApp())).toBe(false);
    expect((await run(["uninstall", "claude", "--home", sb.fakeHome])).code).toBe(0);
  });
});
