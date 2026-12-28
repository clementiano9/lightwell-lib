import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox, taste, type Sandbox } from "../helpers.ts";
import { entries, FAKE_BIN, readJson, tree } from "../harness-helpers.ts";
import { parseShimTarget, renderShim } from "../../src/install/shim.ts";
import { shimStatus } from "../../src/install/status.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => sb.cleanup());

const shim = () => join(sb.fakeHome, ".local", "bin", "taste");
const installShim = (extra: string[] = []) => taste(sb, ["install", "shim", "--home", sb.fakeHome, ...extra]);
const uninstallShim = (extra: string[] = []) => taste(sb, ["uninstall", "shim", "--home", sb.fakeHome, ...extra]);

function stubTarget(name = "real-taste"): string {
  const p = join(sb.root, name);
  writeFileSync(p, '#!/bin/sh\necho "real:$*"\nexit 3\n', { mode: 0o755 });
  chmodSync(p, 0o755);
  return p;
}

async function runShim(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn([shim(), ...args], { env: { PATH: "/usr/bin:/bin", ...env }, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, code };
}

describe("taste install shim", () => {
  test("writes an executable sh script (not a symlink) that runs the target", async () => {
    const target = stubTarget();
    const r = await installShim(["--target", target]);
    expect(r.code).toBe(0);
    expect(lstatSync(shim()).isSymbolicLink()).toBe(false);
    expect(statSync(shim()).mode & 0o777).toBe(0o755);
    expect(readFileSync(shim(), "utf8").startsWith("#!/bin/sh\n")).toBe(true);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(target);
    const run = await runShim(["list", "--json"]);
    expect(run).toMatchObject({ stdout: "real:list --json\n", code: 3 });
  });

  test("a target path with quotes and spaces survives", async () => {
    const odd = join(sb.root, "it's here");
    mkdirSync(odd);
    const target = join(odd, "taste");
    writeFileSync(target, '#!/bin/sh\necho "[$1]"\n', { mode: 0o755 });
    await installShim(["--target", target]);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(target);
    expect((await runShim(["a b"])).stdout).toBe("[a b]\n");
  });

  test("with the target gone, hook exits 0 silently and other commands exit 127 with the message", async () => {
    const target = stubTarget();
    await installShim(["--target", target]);
    rmSync(target);
    const hook = await runShim(["hook", "claude-prompt"]);
    expect(hook).toEqual({ stdout: "", stderr: "", code: 0 });
    const list = await runShim(["list"]);
    expect(list.code).toBe(127);
    expect(list.stdout).toBe("");
    expect(list.stderr).toBe(`Lightwell is not at ${target}. Open Lightwell, or run taste install shim.\n`);
  });

  test("is recorded, a second run changes nothing, and uninstall removes it and the folders it made", async () => {
    const target = stubTarget();
    const before = tree(sb.fakeHome);
    expect((await installShim(["--target", target])).code).toBe(0);
    expect(readJson(join(sb.state, "install-capture.json")).installs[`shim:${sb.fakeHome}`].bin).toBe(target);
    const again = await installShim(["--target", target, "--json"]);
    expect(again.json<any>().changes).toEqual([{ file: shim(), action: "unchanged" }]);
    expect((await uninstallShim()).code).toBe(0);
    expect(entries(sb.fakeHome)).toEqual([]);
    expect(tree(sb.fakeHome)).toEqual(before);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
  });

  test("--dry-run writes nothing", async () => {
    const r = await installShim(["--target", stubTarget(), "--dry-run"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("dry run");
    expect(entries(sb.fakeHome)).toEqual([]);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
  });

  test("tells where to put the PATH line, and never writes a shell file", async () => {
    const r = await installShim(["--target", stubTarget()]);
    expect(r.stderr).toContain('export PATH="$HOME/.local/bin:$PATH"');
    expect(entries(sb.fakeHome).filter((e) => /zsh|bash|profile/.test(e))).toEqual([]);
    const onPath = await installShim(["--target", stubTarget(), "--json"]);
    expect(onPath.code).toBe(0);
    const quiet = await taste(sb, ["install", "shim", "--home", sb.fakeHome, "--target", stubTarget()], { env: { PATH: `${join(sb.fakeHome, ".local", "bin")}:/usr/bin:/bin` } });
    expect(quiet.stderr).not.toContain("PATH");
  });

  test("a symlink already at the path is replaced, never written through, and put back on uninstall", async () => {
    const real = join(sb.root, "dist-taste");
    writeFileSync(real, "BINARY", { mode: 0o755 });
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    symlinkSync(real, shim());
    expect((await installShim(["--target", stubTarget()])).code).toBe(0);
    expect(readFileSync(real, "utf8")).toBe("BINARY");
    expect(lstatSync(shim()).isSymbolicLink()).toBe(false);
    expect((await uninstallShim()).code).toBe(0);
    expect(lstatSync(shim()).isSymbolicLink()).toBe(true);
    expect(readlinkSync(shim())).toBe(real);
    expect(readFileSync(real, "utf8")).toBe("BINARY");
    expect(existsSync(join(sb.state, "shim-replaced-links.json"))).toBe(false);
  });

  test("a foreign file at the path is backed up and restored byte for byte", async () => {
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    writeFileSync(shim(), "#!/bin/sh\necho mine\n", { mode: 0o700 });
    await installShim(["--target", stubTarget()]);
    expect(readFileSync(shim(), "utf8")).toContain("Lightwell shim");
    await uninstallShim();
    expect(readFileSync(shim(), "utf8")).toBe("#!/bin/sh\necho mine\n");
  });

  test("uninstall leaves a file it did not write alone", async () => {
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    writeFileSync(shim(), "#!/bin/sh\necho mine\n", { mode: 0o755 });
    const r = await uninstallShim();
    expect(r.code).toBe(0);
    expect(readFileSync(shim(), "utf8")).toBe("#!/bin/sh\necho mine\n");
    expect(r.stderr).toContain("left alone");
  });
});

describe("a shim must never call itself", () => {
  const fakeBinary = () => {
    const p = join(sb.root, "fake-binary");
    writeFileSync(p, "#!/bin/sh\n# the compiled binary also contains the words Lightwell shim\necho real\n", { mode: 0o755 });
    return p;
  };

  test("install shim refuses a target that is the shim path, a copy of the shim, or a symlink to it", async () => {
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    copyFileSync(fakeBinary(), shim());
    chmodSync(shim(), 0o755);
    expect((await installShim(["--target", shim()])).code).toBe(7);

    await installShim(["--target", fakeBinary()]);
    const copy = join(sb.root, "shim-copy");
    copyFileSync(shim(), copy);
    chmodSync(copy, 0o755);
    const link = join(sb.root, "shim-link");
    symlinkSync(shim(), link);
    for (const t of [shim(), copy, link]) {
      const r = await installShim(["--target", t]);
      expect(r.code).toBe(7);
      expect(r.stderr).toContain("would call itself");
    }
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(fakeBinary());
  });

  test("install all --bin <the shim path> exits 7 and writes nothing", async () => {
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    copyFileSync(fakeBinary(), shim());
    chmodSync(shim(), 0o755);
    const before = tree(sb.fakeHome);
    expect((await taste(sb, ["install", "all", "--home", sb.fakeHome, "--bin", shim()])).code).toBe(7);
    expect(tree(sb.fakeHome)).toEqual(before);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
  });

  test("a binary that merely contains the words 'Lightwell shim' is a fine target", async () => {
    expect((await installShim(["--target", fakeBinary()])).code).toBe(0);
  });

  test("a shim that points at itself exits 0 for hook and 127 otherwise instead of looping", async () => {
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    writeFileSync(shim(), renderShim(shim()), { mode: 0o755 });
    expect(await runShim(["hook", "claude-prompt"])).toEqual({ stdout: "", stderr: "", code: 0 });
    expect((await runShim(["list"])).code).toBe(127);
  });

  test("a wrapper script that execs the shim does not loop: hook exits 0, other commands exit 127", async () => {
    const wrapper = join(sb.root, "taste-native-host");
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    writeFileSync(wrapper, `#!/bin/sh\nexec '${shim()}' "$@"\n`, { mode: 0o755 });
    expect((await installShim(["--target", wrapper])).code).toBe(0);
    expect(await runShim(["hook", "claude-prompt"])).toEqual({ stdout: "", stderr: "", code: 0 });
    const list = await runShim(["list"]);
    expect(list.code).toBe(127);
    expect(list.stderr).toContain("Lightwell shim loop detected");
    expect(list.stderr).not.toContain("Lightwell is not at");
    expect(readFileSync(shim(), "utf8")).toContain("LIGHTWELL_SHIM_DEPTH");
  });

  test("a directory or a non-executable file is refused as a target, and the shim copes if one appears later", async () => {
    const dir = join(sb.root, "adir");
    mkdirSync(dir);
    const plain = join(sb.root, "plain");
    writeFileSync(plain, "x", { mode: 0o644 });
    expect((await installShim(["--target", dir])).code).toBe(6);
    expect((await installShim(["--target", plain])).code).toBe(6);
    expect(entries(sb.fakeHome)).toEqual([]);
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    writeFileSync(shim(), renderShim(dir), { mode: 0o755 });
    expect(await runShim(["hook", "x"])).toEqual({ stdout: "", stderr: "", code: 0 });
    expect((await runShim(["list"])).code).toBe(127);
  });
});

describe("the installed app is the default shim target", () => {
  const fakeApp = () => {
    const bin = join(sb.root, "apps", "Lightwell.app", "Contents", "MacOS", "taste");
    mkdirSync(join(bin, ".."), { recursive: true });
    writeFileSync(bin, '#!/bin/sh\necho "app:$*"\n', { mode: 0o755 });
    return { app: join(sb.root, "apps", "Lightwell.app"), bin };
  };

  test("install shim and install all point the shim at it when no --bin or --target is given", async () => {
    const { app, bin } = fakeApp();
    expect((await taste(sb, ["install", "shim", "--home", sb.fakeHome], { env: { LIGHTWELL_APP: app } })).code).toBe(0);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(bin);
    expect(await runShim(["list"])).toMatchObject({ stdout: "app:list\n", code: 0 });
    rmSync(shim());
    expect((await taste(sb, ["install", "all", "--home", sb.fakeHome, "--mcp-mode", "direct"], { env: { LIGHTWELL_APP: app } })).code).toBe(0);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(bin);
  });

  test("an explicit --target or --bin still wins, and a sandboxed run ignores /Applications", async () => {
    const { app } = fakeApp();
    const target = stubTarget();
    await installShim(["--target", target]);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(target);
    expect((await taste(sb, ["install", "all", "--home", sb.fakeHome, "--mcp-mode", "direct", "--bin", target], { env: { LIGHTWELL_APP: app } })).code).toBe(0);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(target);
    rmSync(shim());
    expect((await taste(sb, ["install", "shim", "--home", sb.fakeHome])).code).toBe(0);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).not.toContain("Lightwell.app");
  });
});

describe("the shim's loop guard does not leak into the programs taste starts", () => {
  test("taste removes LIGHTWELL_SHIM_DEPTH from its environment before it runs anything", async () => {
    const bin = join(sb.root, "stubbin");
    mkdirSync(bin);
    const out = join(sb.root, "depth.txt");
    writeFileSync(join(bin, "claude"), `#!/bin/sh\necho "[$LIGHTWELL_SHIM_DEPTH]" >> '${out}'\nexit 0\n`, { mode: 0o755 });
    const r = await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--bin", FAKE_BIN, "--mcp-mode", "cli"], { env: { PATH: `${bin}:/usr/bin:/bin`, LIGHTWELL_SHIM_DEPTH: "1" } });
    expect(r.code).toBe(0);
    const lines = readFileSync(out, "utf8").trim().split("\n");
    expect(lines.length).toBeGreaterThan(0);
    expect(new Set(lines)).toEqual(new Set(["[]"]));
  });
});

describe("a symlink at the shim path is replaced, not mistaken for a self-target", () => {
  const linkToBinary = () => {
    const bin = stubTarget("dist-taste");
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    symlinkSync(bin, shim());
    return bin;
  };
  const expectReplaced = (bin: string) => {
    expect(lstatSync(shim()).isSymbolicLink()).toBe(false);
    expect(realpathSync(parseShimTarget(readFileSync(shim(), "utf8"))!)).toBe(realpathSync(bin));
    expect(readFileSync(bin, "utf8")).toContain("real:");
  };

  test("install shim --target <binary> works", async () => {
    const bin = linkToBinary();
    expect((await installShim(["--target", bin])).code).toBe(0);
    expectReplaced(bin);
  });

  test("install shim --target <the link itself> uses the binary the link points at", async () => {
    const bin = linkToBinary();
    expect((await installShim(["--target", shim()])).code).toBe(0);
    expectReplaced(bin);
  });

  test("install shim --target <another link to the shim link> stores the binary the links lead to", async () => {
    const bin = linkToBinary();
    const other = join(sb.root, "other-link");
    symlinkSync(shim(), other);
    expect((await installShim(["--target", other])).code).toBe(0);
    expectReplaced(bin);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(realpathSync(bin));
    expect(await runShim(["list", "--json"])).toMatchObject({ stdout: "real:list --json\n", code: 3 });
  });

  test("a --target symlink is stored as the file it leads to", async () => {
    const bin = stubTarget("dist-taste");
    const link = join(sb.root, "taste-link");
    symlinkSync(bin, link);
    expect((await installShim(["--target", link])).code).toBe(0);
    expect(parseShimTarget(readFileSync(shim(), "utf8"))).toBe(realpathSync(bin));
  });

  test("a symlink put back by hand after the shim was removed is the one saved and restored", async () => {
    const first = stubTarget("first-taste");
    const second = stubTarget("second-taste");
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    symlinkSync(first, shim());
    expect((await installShim(["--target", first])).code).toBe(0);
    rmSync(shim());
    symlinkSync(second, shim());
    expect((await installShim(["--target", first])).code).toBe(0);
    expect((await uninstallShim()).code).toBe(0);
    expect(readlinkSync(shim())).toBe(second);
    expect(existsSync(join(sb.state, "shim-replaced-links.json"))).toBe(false);
  });

  test("install all --bin <binary> works and the hooks point at the new shim", async () => {
    const bin = linkToBinary();
    const r = await taste(sb, ["install", "all", "--home", sb.fakeHome, "--mcp-mode", "direct", "--bin", bin]);
    expect(r.code).toBe(0);
    expectReplaced(bin);
  });

  test("a hard link to the shim is still refused", async () => {
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    writeFileSync(shim(), "#!/bin/sh\necho x\n", { mode: 0o755 });
    const hard = join(sb.root, "hard");
    linkSync(shim(), hard);
    expect((await installShim(["--target", hard])).code).toBe(7);
  });
});

describe("uninstall and lookup only trust our own shim", () => {
  test("a foreign file that replaced a recorded shim is left alone, but the record and saved link are forgotten", async () => {
    const bin = stubTarget("dist-taste");
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    symlinkSync(bin, shim());
    await installShim(["--target", bin]);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(true);
    expect(existsSync(join(sb.state, "shim-replaced-links.json"))).toBe(true);
    rmSync(shim());
    writeFileSync(shim(), "#!/bin/sh\necho mine\n", { mode: 0o755 });
    const r = await uninstallShim();
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("record was removed");
    expect(readFileSync(shim(), "utf8")).toBe("#!/bin/sh\necho mine\n");
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
    expect(existsSync(join(sb.state, "shim-replaced-links.json"))).toBe(false);
  });

  test("uninstall without a record leaves a copy of, or a symlink to, something that merely mentions Lightwell shim", async () => {
    const fake = join(sb.root, "dist-taste");
    writeFileSync(fake, "#!/bin/sh\n# Lightwell shim in a compiled binary\n", { mode: 0o755 });
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    symlinkSync(fake, shim());
    expect((await uninstallShim()).code).toBe(0);
    expect(lstatSync(shim()).isSymbolicLink()).toBe(true);
    expect(readFileSync(fake, "utf8")).toContain("Lightwell shim");
    rmSync(shim());
    copyFileSync(fake, shim());
    expect((await uninstallShim()).code).toBe(0);
    expect(readFileSync(shim(), "utf8")).toContain("Lightwell shim");
    expect((await taste(sb, ["uninstall", "all", "--home", sb.fakeHome])).code).toBe(0);
    expect(existsSync(shim())).toBe(true);
  });

  test("a symlink at the shim path is not picked as the binary for integrations", async () => {
    const fake = join(sb.root, "dist-taste");
    writeFileSync(fake, "#!/bin/sh\n", { mode: 0o755 });
    mkdirSync(join(sb.fakeHome, ".local", "bin"), { recursive: true });
    symlinkSync(fake, shim());
    expect((await taste(sb, ["install", "gemini", "--home", sb.fakeHome])).code).toBe(0);
    const text = readFileSync(join(sb.fakeHome, ".gemini", "settings.json"), "utf8");
    expect(text).not.toContain(shim());
    expect(text).toContain(" hook gemini-before-agent");
  });

  test("a recorded shim that was replaced by a symlink is left alone", async () => {
    await installShim(["--target", stubTarget()]);
    const other = join(sb.root, "other");
    writeFileSync(other, "keep", { mode: 0o755 });
    rmSync(shim());
    symlinkSync(other, shim());
    expect((await uninstallShim()).code).toBe(0);
    expect(lstatSync(shim()).isSymbolicLink()).toBe(true);
    expect(readFileSync(other, "utf8")).toBe("keep");
  });
});

describe("taste doctor shim row", () => {
  const doctor = async (env: Record<string, string> = {}) => (await taste(sb, ["doctor", "--json", "--home", sb.fakeHome], { env })).json<any>();

  test("shows missing, ok with the PATH hint, and a stale target as a warning", async () => {
    expect((await doctor()).shim).toMatchObject({ status: "missing" });
    const target = stubTarget();
    await installShim(["--target", target]);
    const ok = await doctor({ PATH: "/usr/bin:/bin" });
    expect(ok.shim).toMatchObject({ status: "ok", target, on_path: false, hint: 'export PATH="$HOME/.local/bin:$PATH"' });
    expect(ok.local_bin).toBeDefined();
    rmSync(target);
    const stale = await doctor();
    expect(stale.shim).toMatchObject({ status: "stale target", target });
    expect(stale.warnings.join("\n")).toContain("shim:");
    const text = (await taste(sb, ["doctor", "--home", sb.fakeHome])).stdout;
    expect(text).toContain("stale target");
    expect(existsSync(join(sb.fakeHome, ".zshrc"))).toBe(false);
  });
});

describe("App Translocation", () => {
  const translocated = () => {
    const dir = join(sb.root, "AppTranslocation", "ABC", "d", "Lightwell.app", "Contents", "MacOS");
    mkdirSync(dir, { recursive: true });
    const bin = join(dir, "taste");
    writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
    return bin;
  };

  test("install shim --target, install claude --bin and install raycast --bin all exit 7 and write nothing", async () => {
    const bin = translocated();
    const before = tree(sb.fakeHome);
    expect((await installShim(["--target", bin])).code).toBe(7);
    expect((await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--bin", bin])).code).toBe(7);
    expect((await taste(sb, ["install", "raycast", "--home", sb.fakeHome, "--bin", bin])).code).toBe(7);
    expect((await taste(sb, ["install", "all", "--home", sb.fakeHome, "--bin", bin])).code).toBe(7);
    expect(tree(sb.fakeHome)).toEqual(before);
    expect(existsSync(join(sb.state, "install-manifest.json"))).toBe(false);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
  });
});

describe("integrations point at the shim", () => {
  test("install all writes the shim first and puts its path in the hook and MCP entries", async () => {
    const r = await taste(sb, ["install", "all", "--home", sb.fakeHome, "--mcp-mode", "direct", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json<any>().items[0]).toMatchObject({ target: "shim", action: "install" });
    expect(existsSync(shim())).toBe(true);
    const settings = readJson(join(sb.fakeHome, ".claude", "settings.json"));
    expect(JSON.stringify(settings.hooks)).toContain(`${shim()} hook claude-session`);
    expect(JSON.stringify(settings.hooks)).not.toContain("hook claude-prompt");
    expect(readJson(join(sb.fakeHome, ".claude.json")).mcpServers.lightwell.command).toBe(shim());
    expect(readFileSync(join(sb.fakeHome, ".codex", "hooks.json"), "utf8")).toContain(`${shim()} hook codex-prompt`);
  });

  test("with the target gone the installed hook command is silent and exits 0, other commands exit 127", async () => {
    const target = stubTarget();
    await installShim(["--target", target]);
    expect((await taste(sb, ["install", "claude", "--home", sb.fakeHome, "--mcp-mode", "direct", "--every-prompt"])).code).toBe(0);
    const cmd = readJson(join(sb.fakeHome, ".claude", "settings.json")).hooks.UserPromptSubmit.flatMap((g: any) => g.hooks).find((h: any) => h.command.includes("hook claude-prompt")).command;
    expect(cmd.startsWith(shim())).toBe(true);
    rmSync(target);
    const proc = Bun.spawn(["sh", "-c", cmd], { env: { PATH: "/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
    expect(await proc.exited).toBe(0);
    expect(await new Response(proc.stdout).text()).toBe("");
    expect(await new Response(proc.stderr).text()).toBe("");
    expect((await runShim(["list"])).code).toBe(127);
  });

  test("an existing shim is what a single harness install and a capture install point at", async () => {
    await installShim(["--target", stubTarget()]);
    await taste(sb, ["install", "gemini", "--home", sb.fakeHome]);
    expect(readFileSync(join(sb.fakeHome, ".gemini", "settings.json"), "utf8")).toContain(`${shim()} hook gemini-before-agent`);
    await taste(sb, ["install", "raycast", "--home", sb.fakeHome]);
    expect(readFileSync(join(sb.state, "raycast", "keep-in-lightwell.sh"), "utf8")).toContain(shim());
  });

  test("--bin wins over the shim", async () => {
    await installShim(["--target", stubTarget()]);
    await taste(sb, ["install", "gemini", "--home", sb.fakeHome, "--bin", FAKE_BIN]);
    expect(readFileSync(join(sb.fakeHome, ".gemini", "settings.json"), "utf8")).toContain(`${FAKE_BIN} hook gemini-before-agent`);
  });

  test("install all --dry-run shows the shim and writes nothing", async () => {
    const before = tree(sb.fakeHome);
    const r = await taste(sb, ["install", "all", "--home", sb.fakeHome, "--dry-run", "--json"]);
    expect(r.code).toBe(0);
    const shimItem = r.json<any>().items[0];
    expect(shimItem).toMatchObject({ target: "shim", dry_run: true });
    expect(shimItem.changes[0]).toMatchObject({ file: shim(), action: "create" });
    expect(tree(sb.fakeHome)).toEqual(before);
    expect(existsSync(join(sb.state, "install-capture.json"))).toBe(false);
  });

  test("uninstall all removes the shim, unless a capture integration still points at it", async () => {
    await taste(sb, ["install", "all", "--home", sb.fakeHome, "--mcp-mode", "direct"]);
    expect((await taste(sb, ["uninstall", "all", "--home", sb.fakeHome])).code).toBe(0);
    expect(entries(sb.fakeHome)).toEqual([]);

    await taste(sb, ["install", "all", "--home", sb.fakeHome, "--mcp-mode", "direct"]);
    await taste(sb, ["install", "raycast", "--home", sb.fakeHome]);
    expect((await taste(sb, ["uninstall", "all", "--home", sb.fakeHome])).code).toBe(0);
    expect(existsSync(shim())).toBe(true);
    await taste(sb, ["uninstall", "raycast", "--home", sb.fakeHome]);
    expect((await uninstallShim()).code).toBe(0);
    expect(entries(sb.fakeHome)).toEqual([]);
  });
});

describe("shimStatus", () => {
  const env = (path: string) => ({ PATH: path });

  test("missing, ok with the PATH hint, ok on PATH, stale target, and a file that is not ours", async () => {
    const bin = join(sb.fakeHome, ".local", "bin");
    expect(shimStatus({ home: sb.fakeHome, env: env("/usr/bin") })).toMatchObject({ status: "missing", hint: null });

    const target = stubTarget();
    await installShim(["--target", target]);
    expect(shimStatus({ home: sb.fakeHome, env: env("/usr/bin") })).toMatchObject({ status: "ok", target, on_path: false, hint: 'export PATH="$HOME/.local/bin:$PATH"' });
    expect(shimStatus({ home: sb.fakeHome, env: env(`${bin}:/usr/bin`) })).toMatchObject({ status: "ok", on_path: true, hint: null });

    rmSync(target);
    expect(shimStatus({ home: sb.fakeHome, env: env("/usr/bin") })).toMatchObject({ status: "stale target", target });

    writeFileSync(shim(), "#!/bin/sh\n");
    expect(shimStatus({ home: sb.fakeHome, env: env("/usr/bin") })).toMatchObject({ status: "not ours" });
  });

  test("renderShim is plain sh that parses back", () => {
    const text = renderShim("/a/b'c/taste");
    expect(parseShimTarget(text)).toBe("/a/b'c/taste");
    expect(Bun.spawnSync(["sh", "-n"], { stdin: new TextEncoder().encode(text) }).exitCode).toBe(0);
  });
});
