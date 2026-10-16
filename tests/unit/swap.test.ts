// @dr DR-10, DR-17
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readFrameFile, updateFrameFile } from "../../src/core/frame.ts";
import { swapHooks } from "../../src/core/swap.ts";
import { pathsOf } from "../daemon-helpers.ts";
import { sandbox, type Sandbox } from "../helpers.ts";
import { seedFrame } from "../seed-helpers.ts";

let sb: Sandbox;
beforeEach(() => void (sb = sandbox()));
afterEach(() => {
  swapHooks.beforeSwap = undefined;
  swapHooks.disabled = false;
  sb.cleanup();
});

// What an editor that saves with a temp file and a rename does.
function editorSaves(file: string, from: string, to: string): void {
  const text = readFileSync(file, "utf8");
  expect(text).toContain(from);
  writeFileSync(`${file}.editor`, text.replace(from, to));
  renameSync(`${file}.editor`, file);
}

describe("updating a frame while somebody else saves it", () => {
  test("a save that lands before the swap is merged, not overwritten", () => {
    const f = seedFrame(pathsOf(sb), { title: "Swap one", fm: { note: "start" } });
    let first = true;
    updateFrameFile(f.file, (doc) => {
      if (first) {
        first = false;
        editorSaves(f.file, 'note: "start"', 'note: "start plus the owner"');
      }
      doc.fm.summary = "daemon was here";
    });
    const fm = readFrameFile(f.file).fm;
    expect(fm.note).toBe("start plus the owner");
    expect(fm.summary).toBe("daemon was here");
  });

  test("a save that slips in between the last check and the swap is found afterwards and merged", () => {
    const f = seedFrame(pathsOf(sb), { title: "Swap two", fm: { note: "start" } });
    let fired = false;
    swapHooks.beforeSwap = () => {
      if (fired) return;
      fired = true;
      editorSaves(f.file, 'note: "start"', 'note: "start plus the owner"');
    };
    const calls: number[] = [];
    updateFrameFile(f.file, (doc) => {
      calls.push(calls.length);
      doc.fm.summary = "daemon was here";
    });
    expect(fired).toBe(true);
    expect(calls.length).toBeGreaterThanOrEqual(2);
    const fm = readFrameFile(f.file).fm;
    expect(fm.note).toBe("start plus the owner");
    expect(fm.summary).toBe("daemon was here");
  });

  test("without swap support the rename is guarded by the same check", () => {
    swapHooks.disabled = true;
    const f = seedFrame(pathsOf(sb), { title: "Swap three", fm: { note: "start" } });
    let first = true;
    updateFrameFile(f.file, (doc) => {
      if (first) {
        first = false;
        editorSaves(f.file, 'note: "start"', 'note: "start plus the owner"');
      }
      doc.fm.summary = "daemon was here";
    });
    const fm = readFrameFile(f.file).fm;
    expect(fm.note).toBe("start plus the owner");
    expect(fm.summary).toBe("daemon was here");
  });

  test("an edit nobody races leaves no temp files behind and keeps the file valid", () => {
    const paths = pathsOf(sb);
    const f = seedFrame(paths, { title: "Swap four", fm: { note: "start" } });
    for (let i = 0; i < 20; i++) updateFrameFile(f.file, (doc) => void (doc.fm.note = `${doc.fm.note} ${i}`));
    expect(readdirSync(join(paths.library, "frames")).filter((n) => n.startsWith("."))).toEqual([]);
    expect(readFrameFile(f.file).fm.note).toBe(`start ${Array.from({ length: 20 }, (_, i) => i).join(" ")}`);
  });

  test("a frame that vanished meanwhile is reported, not recreated", () => {
    const paths = pathsOf(sb);
    const f = seedFrame(paths, { title: "Swap five" });
    swapHooks.beforeSwap = () => renameSync(f.file, `${f.file}.gone`);
    expect(() => updateFrameFile(f.file, (doc) => void (doc.fm.summary = "x"))).toThrow(/no longer exists/);
    expect(readdirSync(join(paths.library, "frames")).filter((n) => !n.endsWith(".gone"))).toEqual([]);
  });
});
