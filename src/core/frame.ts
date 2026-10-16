import { readFileSync, renameSync, statSync } from "node:fs";
import { CliError, EXIT } from "./errors.ts";
import { parseDoc, stringifyDoc } from "./frontmatter.ts";
import { withPathLock } from "./lock.ts";
import { dropTmp, identityOf, sameIdentity, swapInto, writeTmp, type Identity } from "./swap.ts";
import { FRAME_KEY_ORDER, normalizeFrame, type FM } from "./schema.ts";

export interface FrameDoc {
  fm: FM;
  body: string;
}

export function parseFrameText(text: string): FrameDoc {
  const { data, body } = parseDoc(text);
  return { fm: normalizeFrame(data as FM), body };
}

export function serializeFrame(fm: FM, body: string): string {
  return stringifyDoc(fm, body, FRAME_KEY_ORDER);
}

export function readFrameFile(path: string): FrameDoc & { mtimeMs: number; raw: string } {
  const st = statSync(path);
  const raw = readFileSync(path, "utf8");
  return { ...parseFrameText(raw), mtimeMs: st.mtimeMs, raw };
}

// Read, merge, write. The new version is written to a temp file and swapped into place atomically, which hands
// back the version it replaced: if that is not the one that was read, somebody wrote in between (an editor, another
// process), and their version is merged again instead of being overwritten. Where swapping is not available
// the temp file is renamed after an mtime check made as late as possible.
export function updateFrameFile(
  path: string,
  mutate: (doc: FrameDoc) => void,
  tries = 3,
): FrameDoc & { mtimeMs: number } {
  return withPathLock(path, () => {
    let expect: Identity = identityOf(statSync(path));
    let raw = readFileSync(path, "utf8");
    for (let attempt = 0; attempt < Math.max(tries, 6); attempt++) {
      const doc = parseFrameText(raw);
      mutate(doc);
      const { tmp, identity: ours } = writeTmp(path, serializeFrame(doc.fm, doc.body));
      // Cheap check first: most of the time a change is seen here, before our stale version could be seen by anyone.
      const now = identityOf(statSync(path));
      if (!sameIdentity(now, expect)) {
        dropTmp(tmp);
        expect = now;
        raw = readFileSync(path, "utf8");
        continue;
      }
      let swap;
      try {
        swap = swapInto(tmp, path);
      } catch (e) {
        dropTmp(tmp);
        throw e;
      }
      if (swap.swapped) {
        if (sameIdentity(swap.displaced!, expect)) {
          dropTmp(tmp);
          return { ...doc, mtimeMs: ours.mtimeMs };
        }
        try {
          raw = readFileSync(tmp, "utf8");
          parseFrameText(raw);
        } catch (e) {
          swapInto(tmp, path); // not a readable frame: put it back where it was
          dropTmp(tmp);
          throw e;
        }
        dropTmp(tmp);
        expect = ours;
        continue;
      }
      renameSync(tmp, path);
      return { ...doc, mtimeMs: ours.mtimeMs };
    }
    throw new CliError(EXIT.conflict, `${path} kept changing while it was being written`);
  });
}

export interface BodyParts {
  title: string | null;
  preamble: string;
  text_seen: string;
  transcript: string;
  page: string;
  other: string;
}

const SECTION_KEYS: Record<string, "text_seen" | "transcript" | "page"> = {
  "Text seen": "text_seen",
  Transcript: "transcript",
  Page: "page",
};

export function splitBody(body: string): BodyParts {
  const parts: BodyParts = { title: null, preamble: "", text_seen: "", transcript: "", page: "", other: "" };
  const lines = body.split("\n");
  let i = 0;
  while (i < lines.length && lines[i]!.trim() === "") i++;
  if (i < lines.length && /^# /.test(lines[i]!)) {
    parts.title = lines[i]!.slice(2).trim();
    i++;
  }
  let target: keyof BodyParts | "preamble" = "preamble";
  const buckets: Record<string, string[]> = { preamble: [], text_seen: [], transcript: [], page: [], other: [] };
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    const h = /^## (.*?)\s*$/.exec(line);
    if (h) {
      const key = SECTION_KEYS[h[1]!];
      if (key) {
        target = key;
        continue;
      }
      target = "other";
    }
    buckets[target]!.push(line);
  }
  for (const k of ["preamble", "text_seen", "transcript", "page", "other"] as const) parts[k] = buckets[k]!.join("\n").trim();
  return parts;
}

export function titleBody(title: string, text?: string): string {
  const t = text?.trim();
  return t ? `# ${title}\n\n${t}\n` : `# ${title}\n`;
}
