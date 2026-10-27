import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { bundledVision } from "./bundle.ts";

export interface ToolInfo {
  name: string;
  status: "ok" | "missing";
  path: string | null;
  version: string | null;
  note: string;
}

interface ToolSpec {
  name: string;
  override?: string;
  versionArgs?: string[];
  note: string;
}

// Every tool is optional: a missing one makes its enrichment stage skip, never fail (PRD 5.10).
const SPECS: ToolSpec[] = [
  { name: "magick", versionArgs: ["-version"], note: "palette, light and thumbnails fall back to sips" },
  { name: "sips", note: "AVIF and HEIC conversion, thumbnail fallback" },
  { name: "ffmpeg", versionArgs: ["-version"], note: "video keyframes" },
  { name: "exiftool", versionArgs: ["-ver"], note: "photo metadata (GPS is always dropped)" },
  { name: "yt-dlp", override: "TASTE_YTDLP", versionArgs: ["--version"], note: "video page metadata and captions" },
  { name: "lightwell-vision", override: "TASTE_VISION", versionArgs: ["version"], note: "text seen in images, labels, look-alike search, voice notes" },
  { name: "ditto", note: "export and import of zip archives" },
  { name: "claude", override: "TASTE_CLAUDE_BIN", versionArgs: ["--version"], note: "cloud tag and summary enrichment (stage 10, provider: cli)" },
];

// Where a tool lives: explicit override, then next to this binary, then PATH.
export function findTool(name: string, env: Record<string, string | undefined> = process.env, execPath: string = process.execPath): string | null {
  const spec = SPECS.find((s) => s.name === name);
  const override = spec?.override ? env[spec.override] : undefined;
  if (override) return existsSync(override) ? override : null;
  if (name === "lightwell-vision") {
    for (const c of [bundledVision(execPath), join(dirname(execPath), "lightwell-vision")]) if (c && existsSync(c)) return c;
  }
  return Bun.which(name, { PATH: env.PATH ?? "" });
}

async function versionOf(path: string, args: string[]): Promise<string | null> {
  try {
    const p = Bun.spawn([path, ...args], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
    const timer = setTimeout(() => p.kill(), 2500);
    const text = await new Response(p.stdout).text();
    clearTimeout(timer);
    const line = text.split("\n").find((l) => l.trim() !== "");
    return line ? line.trim().slice(0, 80) : null;
  } catch {
    return null;
  }
}

export async function probeTools(env: Record<string, string | undefined> = process.env): Promise<ToolInfo[]> {
  return Promise.all(
    SPECS.map(async (s): Promise<ToolInfo> => {
      const path = findTool(s.name, env);
      if (!path) return { name: s.name, status: "missing", path: null, version: null, note: s.note };
      return { name: s.name, status: "ok", path, version: s.versionArgs ? await versionOf(path, s.versionArgs) : null, note: s.note };
    }),
  );
}
