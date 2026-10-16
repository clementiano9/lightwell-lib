// @dr DR-01, DR-07
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, sandbox } from "../helpers.ts";

const OUT = realpathSync(mkdtempSync(join(tmpdir(), "lw-app-bundle-")));
const APP = join(OUT, "Lightwell.app");
const MACOS = join(APP, "Contents", "MacOS");
const TASTE = join(MACOS, "taste");

const run = (cmd: string[], env?: Record<string, string>) => {
  const p = Bun.spawnSync(cmd, { cwd: ROOT, env: env ?? process.env, stdout: "pipe", stderr: "pipe", timeout: 60_000 });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
};

beforeAll(() => {
  const p = Bun.spawnSync([join(ROOT, "scripts", "build-app.sh"), OUT], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`scripts/build-app.sh failed: ${p.stderr.toString()}`);
}, 300_000);

afterAll(() => rmSync(OUT, { recursive: true, force: true }));

describe("scripts/build-app.sh", () => {
  test("lays out the three binaries, the web app, the extension and the Info.plist", () => {
    for (const f of ["Contents/MacOS/Lightwell", "Contents/MacOS/taste", "Contents/MacOS/lightwell-vision", "Contents/Resources/app/index.html", "Contents/Resources/extension/manifest.json", "Contents/Info.plist"]) {
      expect(existsSync(join(APP, f))).toBe(true);
    }
    expect(existsSync(join(MACOS, "taste.new"))).toBe(false);
    expect(existsSync(join(OUT, ".Lightwell.app.building"))).toBe(false);
  });

  test("the Info.plist passes plutil -lint and names the Lightwell executable", () => {
    const file = join(APP, "Contents", "Info.plist");
    expect(run(["plutil", "-lint", file]).out).toContain("OK");
    expect(readFileSync(file, "utf8")).toBe(readFileSync(join(ROOT, "swift", "app", "Info.plist"), "utf8"));
    const plist = JSON.parse(run(["plutil", "-convert", "json", "-o", "-", file]).out);
    expect(plist.CFBundleExecutable).toBe("Lightwell");
  });

  test("codesign --verify --strict --deep passes, and each part is signed with its own identifier", () => {
    expect(run(["codesign", "--verify", "--strict", "--deep", APP]).code).toBe(0);
    const id = (path: string) => /^Identifier=(.+)$/m.exec(run(["codesign", "-dv", path]).err)?.[1];
    expect(id(APP)).toBe("com.lightwell.app");
    expect(id(TASTE)).toBe("com.lightwell.taste");
    expect(id(join(MACOS, "lightwell-vision"))).toBe("com.lightwell.vision");
  });

  test("the Lightwell and vision binaries target macOS 13, the Info.plist minimum", () => {
    const plist = JSON.parse(run(["plutil", "-convert", "json", "-o", "-", join(APP, "Contents", "Info.plist")]).out);
    expect(plist.LSMinimumSystemVersion).toBe("13.0");
    for (const bin of ["Lightwell", "lightwell-vision"]) {
      const minos = /minos (\d+)\.(\d+)/.exec(run(["vtool", "-show-build", join(MACOS, bin)]).out);
      expect(minos).not.toBeNull();
      expect(Number(minos![1])).toBeLessThanOrEqual(13);
    }
  });

  test("every NSServices entry has an empty NSRequiredContext so the item is on by default", () => {
    const plist = JSON.parse(run(["plutil", "-convert", "json", "-o", "-", join(APP, "Contents", "Info.plist")]).out);
    for (const svc of plist.NSServices) expect(svc.NSRequiredContext).toEqual({});
  });

  test("a relative out-dir works from another folder and leaves nothing behind in the repo or the staging folder", () => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), "lw-app-rel-")));
    try {
      const p = Bun.spawnSync([join(ROOT, "scripts", "build-app.sh"), "out"], { cwd: work, stdout: "pipe", stderr: "pipe" });
      expect(p.exitCode).toBe(0);
      expect(existsSync(join(work, "out", "Lightwell.app", "Contents", "MacOS", "taste"))).toBe(true);
      expect(existsSync(join(work, "out", ".Lightwell.app.building"))).toBe(false);
      expect(existsSync(join(ROOT, "out"))).toBe(false);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }, 120_000);

  test("Contents/MacOS/taste --version runs", () => {
    const r = run([TASTE, "--version"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^lightwell \d+\.\d+\.\d+/);
  });

  test("taste doctor --json from inside the bundle finds lightwell-vision and the app folder in Resources", () => {
    const sb = sandbox();
    try {
      const r = run([TASTE, "doctor", "--json"], { ...sb.env, LIGHTWELL_APP: "" });
      const rep = JSON.parse(r.out);
      expect(rep.tools["lightwell-vision"]).toMatchObject({ status: "ok", path: join(MACOS, "lightwell-vision") });
      expect(rep.app_dir).toBe(join(APP, "Contents", "Resources", "app"));
      expect(rep.signing.items.map((i: any) => i.name)).toEqual(expect.arrayContaining(["taste", "app"]));
    } finally {
      sb.cleanup();
    }
  });

  test("the app binary --self-test registers a sandbox chord", () => {
    const sb = sandbox();
    try {
      writeFileSync(join(sb.state, "config.json"), JSON.stringify({ hotkeys: { region: "ctrl+shift+cmd+h", clipboard: null } }));
      const r = run([join(MACOS, "Lightwell"), "--self-test"], sb.env);
      expect(r.out.trim()).toBe("hotkey ctrl+shift+cmd+h registered status=0");
      expect(r.code).toBe(0);
    } finally {
      sb.cleanup();
    }
  });
});
