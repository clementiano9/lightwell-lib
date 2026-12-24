// @dr DR-03
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrameText } from "../../src/core/frame.ts";
import { startDaemonProcess } from "../daemon-helpers.ts";
import { fixture, frameFiles, sandbox, taste, type Sandbox } from "../helpers.ts";

let sb: Sandbox;
let trash: string;
let env: Record<string, string>;
let src: string;

// A stand-in for /usr/bin/trash, so no test touches the real Trash.
beforeEach(() => {
  sb = sandbox();
  trash = join(sb.root, "trash");
  mkdirSync(trash);
  const bin = join(sb.root, "trash-bin");
  writeFileSync(bin, `#!/bin/sh\nmv "$1" "${trash}/"\n`);
  chmodSync(bin, 0o755);
  env = { TASTE_TRASH_BIN: bin };
  src = join(sb.root, "poster.png");
  copyFileSync(fixture("dusk-grain.png"), src);
});
afterEach(() => sb.cleanup());

const turnOn = () => writeFileSync(join(sb.state, "config.json"), JSON.stringify({ capture: { trash_original: true } }));
const add = (via: string, path = src, extra: Record<string, string> = {}) => taste(sb, ["add", "--via", via, "--json", "--", path], { env: { ...env, ...extra } });
const savedCopy = (id: string) => join(sb.home, parseFrameText(readFileSync(join(sb.home, "frames", `${id}.md`), "utf8")).fm.assets.original);

describe("capture.trash_original", () => {
  test("off by default: the original stays", async () => {
    expect((await add("finder")).code).toBe(0);
    expect(existsSync(src)).toBe(true);
  });

  for (const via of ["finder", "drop"]) {
    test(`on, via ${via}: the original goes to the Trash and the library copy is intact`, async () => {
      turnOn();
      const r = await add(via);
      expect(r.code).toBe(0);
      expect(existsSync(src)).toBe(false);
      expect(existsSync(join(trash, "poster.png"))).toBe(true);
      expect(readFileSync(savedCopy(r.json().id)).equals(readFileSync(fixture("dusk-grain.png")))).toBe(true);
    });
  }

  test("on, from a terminal: the original stays", async () => {
    turnOn();
    await add("cli");
    expect(existsSync(src)).toBe(true);
  });

  test("a repeat of a file already kept is moved too, without a second frame", async () => {
    turnOn();
    await add("finder");
    copyFileSync(fixture("dusk-grain.png"), src);
    expect((await add("finder")).json().duplicate).toBe(true);
    expect(existsSync(src)).toBe(false);
    expect(frameFiles(sb).length).toBe(1);
  });

  test("the original stays when the saved copy does not match", async () => {
    const first = await add("finder");
    writeFileSync(savedCopy(first.json().id), "damaged");
    turnOn();
    const r = await add("finder");
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("could not be verified");
    expect(existsSync(src)).toBe(true);
  });

  test("a failed move, a link and a file inside the library all stay, and the add still succeeds", async () => {
    turnOn();
    const failed = await add("finder", src, { TASTE_TRASH_BIN: "/usr/bin/false" });
    expect(failed.code).toBe(0);
    expect(failed.stderr).toContain("the original stayed where it was");
    expect(existsSync(src)).toBe(true);

    const link = join(sb.root, "link.png");
    symlinkSync(src, link);
    expect((await add("finder", link)).code).toBe(0);
    expect(existsSync(link)).toBe(true);
    expect(existsSync(src)).toBe(true);

    const own = savedCopy(failed.json().id);
    expect((await add("finder", own)).code).toBe(0);
    expect(existsSync(own)).toBe(true);
  });
});

describe("PATCH /api/config/capture", () => {
  test("saves the setting, reports it, and rejects anything else", async () => {
    const td = await startDaemonProcess(sb);
    try {
      const r = await td.send("PATCH", "/api/config/capture", { trash_original: true });
      expect(r.status).toBe(200);
      expect(r.json().capture).toEqual({ trash_original: true });
      expect(JSON.parse(readFileSync(join(sb.state, "config.json"), "utf8")).capture).toEqual({ trash_original: true });
      expect((await td.get("/api/doctor")).json().config.capture).toEqual({ trash_original: true });
      expect((await td.send("PATCH", "/api/config/capture", { trash_original: "yes" })).status).toBe(400);
      expect((await td.send("PATCH", "/api/config/capture", { other: true })).status).toBe(400);
    } finally {
      await td.stop();
    }
  });
});
