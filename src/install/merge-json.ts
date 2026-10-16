import { chmodSync, existsSync, lstatSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { CliError, EXIT } from "../core/errors.ts";

export type Json = Record<string, any>;

export interface JsonFile {
  file: string;
  exists: boolean;
  raw: string | null;
  value: Json;
  indent: string | number;
  trailingNewline: boolean;
}

// Reads a JSON settings file and remembers how it was written, so an edit does not reformat the owner's file.
export function readJson(file: string): JsonFile {
  if (!existsSync(file)) return { file, exists: false, raw: null, value: {}, indent: 2, trailingNewline: true };
  const raw = readFileSync(file, "utf8");
  let value: unknown;
  try {
    value = raw.trim() === "" ? {} : JSON.parse(raw);
  } catch (e) {
    throw new CliError(EXIT.invalid, `${file} is not valid JSON (${(e as Error).message}); it was not touched`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new CliError(EXIT.invalid, `${file} does not hold a JSON object; it was not touched`);
  const m = /^\{\r?\n([ \t]+)"/.exec(raw);
  return { file, exists: true, raw, value: value as Json, indent: m ? m[1]! : /^\{"/.test(raw) ? 0 : 2, trailingNewline: raw.endsWith("\n") };
}

export function jsonText(f: Pick<JsonFile, "value" | "indent" | "trailingNewline">): string {
  return JSON.stringify(f.value, null, f.indent === 0 ? undefined : f.indent) + (f.trailingNewline ? "\n" : "");
}

// Writes next to the file and renames, keeping the file's mode. A symlinked file (a dotfiles repo) is written through.
export function writeKeepingMode(file: string, data: string): void {
  let target = file;
  try {
    if (lstatSync(file).isSymbolicLink()) target = realpathSync(file);
  } catch {
    /* new file */
  }
  mkdirSync(dirname(target), { recursive: true });
  const mode = existsSync(target) ? statSync(target).mode & 0o777 : 0o644;
  const tmp = join(dirname(target), `.${basename(target)}.lightwell-${process.pid}-${Date.now().toString(36)}`);
  try {
    writeFileSync(tmp, data, { mode });
    chmodSync(tmp, mode);
    renameSync(tmp, target);
  } catch (e) {
    try {
      unlinkSync(tmp);
    } catch {
      /* already gone */
    }
    throw e;
  }
}

// A hook entry is ours when its command runs `taste hook claude-...` (PRD 5.17).
export const isLightwellHook = (h: unknown, marker = " hook claude-"): boolean =>
  typeof h === "object" && h !== null && typeof (h as Json).command === "string" && ((h as Json).command as string).includes(marker);

export interface HookSpec {
  event: string;
  command: string;
  timeout: number;
  matcher?: string;
}

export interface MergeNote {
  created: string[];
}

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

// Puts one command hook under `hooks.<event>`. Replaces our entry in place when it is already there, adds a group otherwise.
// Returns the containers this call created, so an uninstall can remove exactly those again.
export function upsertHook(settings: Json, spec: HookSpec, marker = " hook claude-"): MergeNote {
  const created: string[] = [];
  if (!isObj(settings.hooks)) {
    if (settings.hooks !== undefined) throw new CliError(EXIT.invalid, "`hooks` in the settings file is not an object; it was not touched");
    settings.hooks = {};
    created.push("hooks");
  }
  if (!Array.isArray(settings.hooks[spec.event])) {
    if (settings.hooks[spec.event] !== undefined) throw new CliError(EXIT.invalid, `\`hooks.${spec.event}\` in the settings file is not a list; it was not touched`);
    settings.hooks[spec.event] = [];
    created.push(`hooks.${spec.event}`);
  }
  const groups: Json[] = settings.hooks[spec.event];
  const entry = { type: "command", command: spec.command, timeout: spec.timeout };
  let placed = false;
  const emptied: Json[] = [];
  for (const g of groups) {
    if (!isObj(g) || !Array.isArray(g.hooks)) continue;
    const mine = g.hooks.filter((h: unknown) => isLightwellHook(h, marker));
    if (!mine.length) continue;
    if (!placed) {
      const first = g.hooks.indexOf(mine[0]);
      g.hooks[first] = { ...(g.hooks[first] as Json), ...entry };
      if (spec.matcher !== undefined && g.hooks.length === 1) g.matcher = spec.matcher;
      placed = true;
      g.hooks = g.hooks.filter((h: unknown, i: number) => i === first || !isLightwellHook(h, marker));
    } else {
      g.hooks = g.hooks.filter((h: unknown) => !isLightwellHook(h, marker));
      if (g.hooks.length === 0) emptied.push(g);
    }
  }
  for (const g of emptied) groups.splice(groups.indexOf(g), 1);
  if (!placed) groups.push({ ...(spec.matcher !== undefined ? { matcher: spec.matcher } : {}), hooks: [entry] });
  return { created };
}

// Takes our hook entries out of every event, drops groups that held only ours, and prunes the containers we created
// (or, without that record, any list or object that our removal left empty).
export function removeHooks(settings: Json, opts: { created?: string[]; marker?: string } = {}): number {
  const marker = opts.marker ?? " hook claude-";
  if (!isObj(settings.hooks)) return 0;
  let removed = 0;
  for (const event of Object.keys(settings.hooks)) {
    const groups = settings.hooks[event];
    if (!Array.isArray(groups)) continue;
    let touched = false;
    const emptied = new Set<unknown>();
    for (const g of groups) {
      if (!isObj(g) || !Array.isArray(g.hooks)) continue;
      const before = g.hooks.length;
      g.hooks = g.hooks.filter((h: unknown) => !isLightwellHook(h, marker));
      if (g.hooks.length !== before) {
        removed += before - g.hooks.length;
        touched = true;
        if (g.hooks.length === 0) emptied.add(g);
      }
    }
    if (touched) settings.hooks[event] = groups.filter((g) => !emptied.has(g));
    const created = opts.created ? opts.created.includes(`hooks.${event}`) : touched;
    if (created && Array.isArray(settings.hooks[event]) && settings.hooks[event].length === 0 && touched) delete settings.hooks[event];
  }
  const hooksCreated = opts.created ? opts.created.includes("hooks") : removed > 0;
  if (hooksCreated && Object.keys(settings.hooks).length === 0 && removed > 0) delete settings.hooks;
  return removed;
}

// ---- unified diff ---------------------------------------------------------------------------------------------

function lcsPairs(a: string[], b: string[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1]! + 1 : Math.max(dp[(i + 1) * w + j]!, dp[i * w + j + 1]!);
  const out: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (dp[(i + 1) * w + j]! >= dp[i * w + j + 1]!) i++;
    else j++;
  }
  return out;
}

// `diff -u` style output. Equal heads and tails are trimmed first, so a one-entry change in a large file stays cheap.
export function unifiedDiff(before: string | null, after: string, fromLabel: string, toLabel: string, context = 3): string {
  const a = before === null ? [] : before.split("\n");
  const b = after.split("\n");
  if (before !== null && before === after) return "";
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const ma = a.slice(head, a.length - tail);
  const mb = b.slice(head, b.length - tail);
  type Op = { t: " " | "-" | "+"; s: string };
  const ops: Op[] = a.slice(0, head).map((s) => ({ t: " " as const, s }));
  if (ma.length * mb.length > 4_000_000) {
    ops.push(...ma.map((s) => ({ t: "-" as const, s })), ...mb.map((s) => ({ t: "+" as const, s })));
  } else {
    let i = 0;
    let j = 0;
    for (const [pi, pj] of [...lcsPairs(ma, mb), [ma.length, mb.length] as [number, number]]) {
      while (i < pi) ops.push({ t: "-", s: ma[i++]! });
      while (j < pj) ops.push({ t: "+", s: mb[j++]! });
      if (pi < ma.length) {
        ops.push({ t: " ", s: ma[pi]! });
        i++;
        j++;
      }
    }
  }
  ops.push(...a.slice(a.length - tail).map((s) => ({ t: " " as const, s })));

  const lines = [`--- ${before === null ? "/dev/null" : fromLabel}`, `+++ ${toLabel}`];
  const changed = ops.map((o, i) => (o.t === " " ? -1 : i)).filter((i) => i >= 0);
  let k = 0;
  while (k < changed.length) {
    let start = Math.max(0, changed[k]! - context);
    let end = Math.min(ops.length, changed[k]! + context + 1);
    let next = k + 1;
    while (next < changed.length && changed[next]! - context <= end) {
      end = Math.min(ops.length, changed[next]! + context + 1);
      next++;
    }
    const slice = ops.slice(start, end);
    const aStart = ops.slice(0, start).filter((o) => o.t !== "+").length;
    const bStart = ops.slice(0, start).filter((o) => o.t !== "-").length;
    const aLen = slice.filter((o) => o.t !== "+").length;
    const bLen = slice.filter((o) => o.t !== "-").length;
    lines.push(`@@ -${aLen === 0 ? aStart : aStart + 1},${aLen} +${bLen === 0 ? bStart : bStart + 1},${bLen} @@`);
    for (const o of slice) lines.push(`${o.t}${o.s}`);
    k = next;
    start = end;
  }
  return lines.join("\n") + "\n";
}
