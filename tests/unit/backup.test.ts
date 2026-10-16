import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Paths } from "../../src/core/paths.ts";
import { backupFiles } from "../../src/install/backup.ts";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

test("two backups in the same millisecond get different folders", () => {
  const root = mkdtempSync(join(tmpdir(), "lw-backup-"));
  roots.push(root);
  const paths: Paths = { library: join(root, "lib"), state: join(root, "state"), cache: join(root, "cache"), logs: join(root, "logs") };
  const file = join(root, "settings.json");
  writeFileSync(file, "{}");
  const now = new Date(2026, 9, 11, 12, 0, 0, 123);
  const dirs = [1, 2, 3].map(() => backupFiles(paths, [file], now).dir);
  expect(new Set(dirs).size).toBe(3);
  expect(dirs[0]!.endsWith("-123")).toBe(true);
  expect(dirs[1]!.endsWith("-123-2")).toBe(true);
});
