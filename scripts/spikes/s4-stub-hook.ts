import { Database } from "bun:sqlite";

// Stub hook: reads a prompt on stdin, opens the 5,000-row cache read-only, runs an FTS query, prints a sheet-like JSON.
const input = JSON.parse((await Bun.stdin.text()) || "{}");
const db = new Database(process.env.S4_DB ?? "", { readonly: true });
const rows = db
  .query("SELECT f.uid, f.title FROM frames f JOIN frames_fts s ON s.rowid = f.rowid WHERE frames_fts MATCH ? ORDER BY rank LIMIT 12")
  .all(String(input.prompt ?? "dusk").split(/\W+/).filter(Boolean).slice(0, 4).join(" OR "));
console.log(JSON.stringify({ n: rows.length }));
