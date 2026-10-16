import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../helpers.ts";

const LIB = join(ROOT, "scripts", "lib-sign.sh");
const MAKE = join(ROOT, "scripts", "make-signing-identity.sh");
const NAME = `Lightwell Test Signing ${process.pid}`;

let dir: string;
let keychain: string;
let searchListBefore: string;

const run = (cmd: string[], env: Record<string, string> = {}) => {
  const p = Bun.spawnSync(cmd, { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
};
const searchList = () => run(["security", "list-keychains"]).out;
const dr = (bin: string) => run(["codesign", "-d", "-r-", bin]).out.trim();
const sign = (bin: string, env: Record<string, string>, ent = "") =>
  run(["sh", "-c", `. "${LIB}"; lw_sign "$@"`, "sh", bin, "com.lightwell.signtest", ...(ent ? [ent] : [])], env);

beforeAll(() => {
  const base = process.env.LW_SANDBOX ?? process.env.LW_SANDBOX_ROOT ?? tmpdir();
  mkdirSync(base, { recursive: true });
  dir = mkdtempSync(join(base, "lw-sign-"));
  keychain = join(dir, "k.keychain-db");
  searchListBefore = searchList();
});

afterAll(() => {
  run(["security", "delete-keychain", keychain]);
  rmSync(dir, { recursive: true, force: true });
});

describe("a temporary keychain", () => {
  test("make-signing-identity creates the identity, is idempotent, and leaves the search list alone", () => {
    expect(run(["security", "create-keychain", "-p", "x", keychain]).code).toBe(0);
    expect(run(["security", "unlock-keychain", "-p", "x", keychain]).code).toBe(0);
    const first = run([MAKE, "--keychain", keychain, "--name", NAME]);
    expect(first.code).toBe(0);
    expect(first.out).toContain("created");
    const second = run([MAKE, "--keychain", keychain, "--name", NAME]);
    expect(second.code).toBe(0);
    expect(second.out).toContain("already in");
    const all = run(["security", "find-identity", "-p", "codesigning", keychain]).out;
    expect(all).toContain(`"${NAME}"`);
    expect(all).toContain("1 identities found");
    expect(searchList()).toBe(searchListBefore);
  });

  test("two different builds get the same designated requirement; an untrusted identity falls back to ad-hoc", () => {
    const binA = join(dir, "build-a");
    const binB = join(dir, "build-b");
    copyFileSync("/usr/bin/true", binA);
    copyFileSync("/usr/bin/false", binB);
    chmodSync(binA, 0o755);
    chmodSync(binB, 0o755);
    const env = { LIGHTWELL_SIGN_ID: NAME, LIGHTWELL_SIGN_KEYCHAIN: keychain };
    const a = sign(binA, env);
    const b = sign(binB, env);
    expect(a.code).toBe(0);
    expect(b.code).toBe(0);

    const trusted = run(["security", "find-identity", "-v", "-p", "codesigning", keychain]).out.includes(`"${NAME}"`);
    if (trusted) {
      expect(run(["codesign", "-dv", binA]).err).toContain(`Authority=${NAME}`);
      expect(dr(binA)).toContain('identifier "com.lightwell.signtest"');
      expect(dr(binA)).toContain("certificate leaf = H");
      expect(dr(binA)).toBe(dr(binB));
    } else {
      // codesign refuses an untrusted self-signed identity ("no identity found"), so lw_sign must warn once and sign ad-hoc.
      // Trusting the identity is an owner-machine step: scripts/make-signing-identity.sh --trust.
      for (const [bin, r] of [[binA, a], [binB, b]] as const) {
        expect(run(["codesign", "-dv", bin]).err).toContain("Signature=adhoc");
        expect(r.err.trim().split("\n")).toHaveLength(1);
        expect(r.err).toContain("ad-hoc");
      }
      expect(run(["codesign", "--verify", "--strict", binA]).code).toBe(0);
    }
  });

  test("--remove deletes the identity and the search list is still the original", () => {
    const r = run([MAKE, "--keychain", keychain, "--name", NAME, "--remove"]);
    expect(r.code).toBe(0);
    expect(run(["security", "find-identity", "-p", "codesigning", keychain]).out).not.toContain(`"${NAME}"`);
    expect(searchList()).toBe(searchListBefore);
  });
});

describe("make-signing-identity keychain names", () => {
  const nameFor = "lw-named";
  let fakeHome: string;
  let stubs: string;
  let named: string;
  let login: string;

  beforeAll(() => {
    fakeHome = join(dir, "fakehome");
    stubs = join(dir, "name-stubs");
    mkdirSync(join(fakeHome, "Library", "Keychains"), { recursive: true });
    mkdirSync(stubs);
    login = join(fakeHome, "Library", "Keychains", "login.keychain-db");
    named = join(dir, `${nameFor}.keychain-db`);
    for (const k of [login, named]) expect(run(["security", "create-keychain", "-p", "x", k]).code).toBe(0);
    writeFileSync(join(stubs, "security"), `#!/bin/sh\nif [ "$1" = list-keychains ]; then echo '    "${named}"'; echo '    "/Library/Keychains/System.keychain"'; exit 0; fi\nexec /usr/bin/security "$@"\n`);
    chmodSync(join(stubs, "security"), 0o755);
  });
  afterAll(() => {
    for (const k of [login, named]) run(["security", "delete-keychain", k]);
  });

  const make = (kc: string, extra: string[] = []) =>
    run([MAKE, "--keychain", kc, "--name", `${NAME} named`, ...extra], { HOME: fakeHome, PATH: `${stubs}:${process.env.PATH}` });

  test("a name known to security list-keychains resolves to its path", () => {
    const r = make(nameFor);
    expect(r.code).toBe(0);
    expect(r.out).toContain(named);
    expect(run(["security", "find-certificate", "-c", `${NAME} named`, named]).code).toBe(0);
    expect(make(nameFor, ["--remove"]).code).toBe(0);
  });

  test("login resolves to the login keychain under HOME (a temp copy here)", () => {
    const r = make("login");
    expect(r.code).toBe(0);
    expect(r.out).toContain(login);
    expect(make("login", ["--remove"]).code).toBe(0);
  });

  test("without --keychain it uses the login keychain", () => {
    const r = run([MAKE, "--name", `${NAME} named`], { HOME: fakeHome, PATH: `${stubs}:${process.env.PATH}` });
    expect(r.code).toBe(0);
    expect(r.out).toContain(login);
    expect(make("login", ["--remove"]).code).toBe(0);
  });

  test("an unknown name fails with a clear message", () => {
    const r = make("no-such-keychain");
    expect(r.code).toBe(2);
    expect(r.err).toContain("keychain not found: no-such-keychain");
  });
});

describe("lw_sign identity choice (stubbed security and codesign)", () => {
  let bindir: string;
  let log: string;
  const stub = (valid: boolean) => {
    writeFileSync(join(bindir, "security"), `#!/bin/sh\n${valid ? `echo '  1) ABCDEF "${NAME}"'` : "echo '     0 valid identities found'"}\n`);
    writeFileSync(join(bindir, "codesign"), `#!/bin/sh\necho "$@" >> "${log}"\n`);
    chmodSync(join(bindir, "security"), 0o755);
    chmodSync(join(bindir, "codesign"), 0o755);
    writeFileSync(log, "");
  };
  const env = () => ({ PATH: `${bindir}:${process.env.PATH}`, LIGHTWELL_SIGN_ID: NAME });

  beforeAll(() => {
    bindir = join(dir, "stubs");
    mkdirSync(bindir);
    log = join(dir, "codesign.log");
  });

  test("a valid identity is used with its name and the identifier, no warning", () => {
    stub(true);
    const r = sign("/x/bin", env());
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(readFileSync(log, "utf8").trim()).toBe(`--force --identifier com.lightwell.signtest --sign ${NAME} /x/bin`);
  });

  test("entitlements switch on the hardened runtime", () => {
    stub(true);
    sign("/x/bin", env(), "/x/e.plist");
    expect(readFileSync(log, "utf8")).toContain("--options runtime --entitlements /x/e.plist");
  });

  test("no valid identity: one warning line and an ad-hoc signature", () => {
    stub(false);
    const r = sign("/x/bin", env());
    expect(r.code).toBe(0);
    expect(r.err.trim().split("\n")).toHaveLength(1);
    expect(readFileSync(log, "utf8").trim()).toBe("--force --identifier com.lightwell.signtest --sign - /x/bin");
  });

  test("when codesign fails, its own message is in the warning (still one line per failure)", () => {
    stub(true);
    writeFileSync(join(bindir, "codesign"), `#!/bin/sh\necho "$@" >> "${log}"\necho "/x/bin: resource fork, Finder information, or similar detritus not allowed" >&2\nexit 1\n`);
    const r = sign("/x/bin", env());
    expect(r.code).toBe(0);
    const lines = r.err.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("detritus not allowed");
    expect(lines[1]).toContain("ad-hoc signing of /x/bin failed");
    expect(lines[1]).toContain("detritus not allowed");
  });
});

describe("build scripts and entitlements", () => {
  const read = (f: string) => readFileSync(join(ROOT, "scripts", f), "utf8");

  test("build.sh compiles to dist/taste.new, smoke-tests it and moves it into place", () => {
    const s = read("build.sh");
    expect(s).toContain("lw_sign");
    expect(s).toMatch(/--outfile "\$NEW"/);
    expect(s).toContain('"$NEW" --version');
    expect(s).toContain("mv -f");
    expect(s).not.toMatch(/--outfile dist\/taste(\s|$)/);
  });

  test("the swift and app builds sign through lw_sign", () => {
    for (const f of ["build-swift.sh", "build-app.sh"]) {
      expect(read(f)).toContain("lw_sign");
      expect(read(f)).not.toMatch(/codesign --force --sign -/);
    }
  });

  test("build-app.sh signs inside-out, gives entitlements only to a Developer ID taste, builds taste as taste.new and verifies deeply", () => {
    const s = read("build-app.sh");
    const at = (needle: string) => s.indexOf(needle);
    expect(at("build-swift.sh")).toBeGreaterThan(-1);
    expect(at("build-swift.sh")).toBeLessThan(at("lw_sign \"$MACOS/taste.new\""));
    expect(at("lw_sign \"$MACOS/taste.new\"")).toBeLessThan(at('lw_sign "$STAGE"'));
    expect(at('lw_sign "$STAGE"')).toBeLessThan(at("codesign --verify --strict --deep"));
    expect(s).toMatch(/"Developer ID Application"\*\)\s+lw_sign "\$MACOS\/taste.new" com.lightwell.taste "\$ROOT\/scripts\/entitlements\/taste.plist"/);
    expect(s).toMatch(/--outfile "\$MACOS\/taste.new"/);
    expect(s).not.toMatch(/dist\/taste(\s|$)/);
  });

  test("taste.plist is valid and holds the five Bun entitlements", () => {
    const p = join(ROOT, "scripts", "entitlements", "taste.plist");
    expect(existsSync(p)).toBe(true);
    expect(run(["plutil", "-lint", p]).out).toContain("OK");
    const text = readFileSync(p, "utf8");
    for (const k of ["allow-jit", "allow-unsigned-executable-memory", "disable-executable-page-protection", "allow-dyld-environment-variables", "disable-library-validation"]) {
      expect(text).toContain(`com.apple.security.cs.${k}`);
    }
  });
});
