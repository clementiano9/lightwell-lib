// Stands in for the owner editing a frame while the daemon works on it. Run as a child process:
//   bun owner-writer.ts <frame file> <count> <mode> <seed>
// mode "lightwell": the CLI's locked read-merge-write (what `taste note` does).
// mode "editor": an outside editor's unlocked read, modify, write temp file, rename.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { editFrameFile } from "../../../src/core/edit.ts";
import { mulberry32 } from "../../helpers.ts";

const [file, countRaw, mode, seedRaw] = process.argv.slice(2) as [string, string, string, string];
const count = Number(countRaw);
const rnd = mulberry32(Number(seedRaw ?? 1));

for (let i = 0; i < count; i++) {
  if (mode === "lightwell") {
    editFrameFile(file, (fm) => {
      fm.note = `${fm.note ?? "start"} ${i}`;
    });
  } else {
    const text = readFileSync(file, "utf8");
    const next = text.replace(/^note: "(.*)"$/m, (_m, cur: string) => `note: "${cur} ${i}"`);
    const tmp = `${file}.editor-tmp`;
    writeFileSync(tmp, next);
    renameSync(tmp, file);
    await Bun.sleep(Math.floor(rnd() * 5));
  }
}
