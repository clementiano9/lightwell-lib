// Keeps one file the moment `startAt` passes, so several of these start their ingest together.
//   bun ingest-racer.ts <startAt epoch ms> <file>
import { resolvePaths } from "../../../src/core/paths.ts";
import { ingest } from "../../../src/core/ingest.ts";

const [startAt, file] = process.argv.slice(2) as [string, string];
while (Date.now() < Number(startAt));
const r = ingest(resolvePaths(), { kind: "file", path: file });
console.log(JSON.stringify({ uid: r.uid, duplicate: r.duplicate }));
