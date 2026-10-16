import { readDecision, type Decision } from "../../core/decision.ts";
import type { FlagSpec } from "../args.ts";
import { CliError, EXIT, type Ctx } from "../ctx.ts";

export const spec: FlagSpec = { sheet: "string", last: "string" };

interface WhyFrame {
  rank: number;
  uid: string | null;
  title: string;
  type: string;
  mood: string[];
  palette: string[];
  why: string;
  path: string;
  image: string | null;
  score: number | null;
  verdict: "used" | "not_this" | null;
}

// Frame lines of a sheet text: "<rank>. title | type | mood | palette | why | frame file | image". Ranks go up to 20 for MCP sheets.
export function parseSheetFrames(text: string): Array<Omit<WhyFrame, "uid" | "score" | "verdict">> {
  const out: Array<Omit<WhyFrame, "uid" | "score" | "verdict">> = [];
  for (const line of text.split("\n")) {
    const m = /^(\d{1,2})\. (.*)$/.exec(line);
    if (!m) continue;
    const f = m[2]!.split(" | ");
    if (f.length < 7) continue;
    out.push({
      rank: Number(m[1]),
      title: f[0]!,
      type: f[1]!,
      mood: f[2]!.split(",").map((x) => x.trim()).filter(Boolean),
      palette: f[3]!.split(" ").filter(Boolean),
      why: f[4]!,
      path: f[5]!,
      image: f[6] === "no image" ? null : f[6]!,
    });
  }
  return out;
}

const HARNESS_NAMES: Record<string, string> = { "claude-code": "claude code", codex: "codex", "gemini-cli": "gemini cli", cursor: "cursor", mcp: "mcp", cli: "cli" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function when(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// The IA's "Nothing handed over" block (step 5, Flow 3): what the last prompt was and why no sheet came out of it.
function decisionLines(d: Decision): string[] {
  const task = d.prompt_head ? ` · "${d.prompt_head}"` : "";
  const fired =
    d.term !== null ? `"${d.term}" (design work)` : d.reason === "forced" ? "#taste in the prompt" : d.reason === "semantic" ? "worded like design work" : "design work";
  return [
    `Last prompt  ${HARNESS_NAMES[d.harness] ?? d.harness} · ${when(d.at)}${task}`,
    `Fired on     ${fired}`,
    d.library_empty ? "Nothing handed over: the library has no frames yet." : "Nothing handed over: no saved frame was close enough to this task.",
    'Hand it over anyway: taste digest --for "<task>"   ·   look at the library: taste list',
  ];
}

// Shows what a harness was handed: the saved sheet text, then one line per frame with its score and why (PRD 4: DR-30).
// When the newest thing a hook did was hand over nothing, that decision is shown instead of an older sheet.
export default async function why(ctx: Ctx): Promise<number> {
  const [{ openDb }, { readSheet, listSheets, latestSheetId }, { appendEvent }] = await Promise.all([
    import("../../cache/db.ts"),
    import("../../core/sheets.ts"),
    import("../../events.ts"),
  ]);
  const sheetArg = ctx.str("sheet");
  const lastArg = ctx.str("last");
  const last = lastArg === undefined ? null : Number(lastArg);
  if (last !== null && (!Number.isInteger(last) || last < 1 || last > 100)) throw new CliError(EXIT.usage, "--last must be a whole number from 1 to 100");
  if (sheetArg !== undefined && last !== null) throw new CliError(EXIT.usage, "use --sheet or --last, not both");

  const db = openDb(ctx.paths);
  try {
    if (last !== null) {
      const items = listSheets(db, ctx.paths, { limit: last }).items.map((row) => {
        const meta = readSheet(ctx.paths, row.id)?.meta;
        return { sheet: row.id, created_at: row.created_at, harness: row.harness, event: row.event, frames: row.frames.length, chars: row.chars, task_head: meta?.task_head ?? null };
      });
      if (ctx.json) ctx.print({ items });
      else if (!items.length) ctx.out("no sheets yet: nothing has been handed to a harness");
      else for (const s of items) ctx.out(`${s.sheet}  ${s.created_at}  ${s.harness}/${s.event}  ${s.frames} frames  ${s.task_head ? `"${s.task_head}"` : ""}`.trimEnd());
      return EXIT.ok;
    }

    const id = sheetArg ?? latestSheetId(db, ctx.paths);
    if (sheetArg === undefined) {
      const decision = readDecision(ctx.paths);
      const newest = id ? readSheet(ctx.paths, id) : null;
      if (decision && (!newest || Date.parse(decision.at) > Date.parse(String(newest.meta.created_at)))) {
        if (ctx.json) ctx.print({ sheet: null, nothing_handed_over: true, decision });
        else for (const line of decisionLines(decision)) ctx.out(line);
        return EXIT.ok;
      }
    }
    if (!id) {
      if (ctx.json) ctx.print({ sheet: null });
      else ctx.out("no sheets yet: nothing has been handed to a harness");
      return EXIT.ok;
    }
    const doc = readSheet(ctx.paths, id);
    if (!doc) throw new CliError(EXIT.notFound, `no sheet '${id}'`);

    const lines = parseSheetFrames(doc.text);
    const frames: WhyFrame[] = lines.map((l, i) => {
      const uid = doc.meta.frames[i] ?? null;
      return {
        rank: l.rank,
        uid,
        title: l.title,
        type: l.type,
        mood: l.mood,
        palette: l.palette,
        why: l.why,
        path: l.path,
        image: l.image,
        score: doc.meta.scores[i] ?? null,
        verdict: uid ? (doc.meta.feedback?.[uid] ?? null) : null,
      };
    });
    const textLines = doc.text.split("\n");
    appendEvent(ctx.paths, "why_run", { sheet: id, harness: doc.meta.harness });

    if (ctx.json) {
      ctx.print({
        sheet: doc.meta.sheet,
        harness: doc.meta.harness,
        event: doc.meta.event,
        session: doc.meta.session ?? null,
        cwd: doc.meta.cwd ?? null,
        task_head: doc.meta.task_head ?? null,
        created_at: doc.meta.created_at,
        chars: doc.meta.chars,
        stamp: textLines[0] ?? "",
        patch: textLines.find((l) => l.startsWith("Patch: ")) ?? null,
        text: doc.text,
        path: doc.path,
        frames,
      });
      return EXIT.ok;
    }

    ctx.out(doc.text);
    ctx.out("");
    ctx.out(`sheet ${doc.meta.sheet}, ${doc.meta.harness} ${doc.meta.event}, ${doc.meta.created_at}, ${doc.meta.chars} characters`);
    ctx.out(`file  ${doc.path}`);
    for (const f of frames) {
      const score = f.score === null || f.score === 0 ? "pinned" : f.score.toFixed(3);
      const verdict = f.verdict ? `  [${f.verdict === "used" ? "used" : "not this"}]` : "";
      ctx.out(`${f.rank}. ${f.title}  score ${score}  why: ${f.why}${verdict}`);
    }
    return EXIT.ok;
  } finally {
    db.close();
  }
}
