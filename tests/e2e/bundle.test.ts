// @dr DR-26
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bundleContents, bundledResource, bundledVision, isBundled, resourcesDir } from "../../src/core/bundle.ts";
import { findFonts } from "../../src/core/export-html.ts";
import { findTool } from "../../src/core/tools.ts";
import { resolveAppDir } from "../../src/daemon/server.ts";
import { findExtensionDir } from "../../src/install/chrome.ts";
import { sandbox, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
let exec = "";
let contents = "";
const savedAppDir = process.env.TASTE_APP_DIR;

beforeEach(() => {
  sb = sandbox();
  delete process.env.TASTE_APP_DIR;
  contents = join(sb.root, "Lightwell.app", "Contents");
  exec = join(contents, "MacOS", "taste");
  mkdirSync(join(contents, "MacOS"), { recursive: true });
  mkdirSync(join(contents, "Resources", "app", "fonts"), { recursive: true });
  mkdirSync(join(contents, "Resources", "extension"), { recursive: true });
  writeFileSync(exec, "");
  writeFileSync(join(contents, "MacOS", "lightwell-vision"), "");
  chmodSync(join(contents, "MacOS", "lightwell-vision"), 0o755);
  writeFileSync(join(contents, "Resources", "app", "index.html"), "<!doctype html>");
  writeFileSync(join(contents, "Resources", "app", "fonts", "newsreader-latin-standard-normal.woff2"), "");
  writeFileSync(join(contents, "Resources", "extension", "manifest.json"), "{}");
});
afterEach(() => {
  if (savedAppDir === undefined) delete process.env.TASTE_APP_DIR;
  else process.env.TASTE_APP_DIR = savedAppDir;
  sb.cleanup();
});

describe("running from inside Lightwell.app", () => {
  test("Contents/MacOS/taste is recognised and gives the Resources folder", () => {
    expect(bundleContents(exec)).toBe(contents);
    expect(isBundled(exec)).toBe(true);
    expect(resourcesDir(exec)).toBe(join(contents, "Resources"));
    expect(bundledResource("app", exec)).toBe(join(contents, "Resources", "app"));
    expect(bundledVision(exec)).toBe(join(contents, "MacOS", "lightwell-vision"));
  });

  test("other binaries are not bundles", () => {
    for (const p of ["/usr/local/bin/taste", join(sb.root, "dist", "taste"), join(contents, "MacOS", "Lightwell"), join(contents, "Resources", "taste"), join(sb.root, "X.app", "MacOS", "taste")]) {
      expect(bundleContents(p)).toBeNull();
      expect(resourcesDir(p)).toBeNull();
      expect(bundledVision(p)).toBeNull();
    }
  });

  test("app, extension, fonts and vision resolve from the fake bundle", () => {
    expect(resolveAppDir(exec)).toBe(join(contents, "Resources", "app"));
    expect(findExtensionDir({}, exec)).toBe(join(contents, "Resources", "extension"));
    expect(findFonts(exec)).toBe(join(contents, "Resources", "app", "fonts"));
    expect(findTool("lightwell-vision", { PATH: "" }, exec)).toBe(join(contents, "MacOS", "lightwell-vision"));
  });

  test("the override variables still win over the bundle", () => {
    const other = join(sb.root, "other-ext");
    mkdirSync(other);
    writeFileSync(join(other, "manifest.json"), "{}");
    expect(findExtensionDir({ TASTE_EXTENSION_DIR: other }, exec)).toBe(other);
    const vision = join(sb.root, "my-vision");
    writeFileSync(vision, "");
    expect(findTool("lightwell-vision", { TASTE_VISION: vision, PATH: "" }, exec)).toBe(vision);
  });

  test("a bundle missing its app folder falls through instead of failing", () => {
    const bare = join(sb.root, "Bare.app", "Contents", "MacOS");
    mkdirSync(bare, { recursive: true });
    const p = join(bare, "taste");
    writeFileSync(p, "");
    expect(findExtensionDir({}, p)).not.toBe(join(sb.root, "Bare.app", "Contents", "Resources", "extension"));
    expect(findTool("lightwell-vision", { PATH: "" }, p)).toBeNull();
  });
});
