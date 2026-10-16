import { existsSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES, ROOT, fixture, taste, type Sandbox } from "./helpers.ts";

export const VISION = join(ROOT, "dist", "lightwell-vision");
export const hasVision = existsSync(VISION);
export const hasMagick = Bun.which("magick") !== null;
export const hasFfmpeg = Bun.which("ffmpeg") !== null;
export const hasExiftool = Bun.which("exiftool") !== null;

// The tests run the CLI from source, where lightwell-vision is not next to the binary.
export const withVision: Record<string, string> = { TASTE_VISION: VISION };
export const FAKE_YTDLP = join(FIXTURES, "bin", "fake-yt-dlp");
export const media = (...p: string[]) => join(FIXTURES, ...p);

export interface Added {
  uid: string;
  id: string;
  file: string;
}

export async function addWait(sb: Sandbox, path: string, extra: string[] = [], env: Record<string, string> = {}): Promise<Added> {
  const r = await taste(sb, ["add", path, "--wait", "--json", ...extra], { env: { ...withVision, ...env } });
  if (r.code !== 0 && r.code !== 10) throw new Error(`add failed (${r.code}): ${r.stderr}`);
  const j = r.json();
  return { uid: j.uid, id: j.id, file: j.path };
}

export async function addFixture(sb: Sandbox, name: string, wait = true): Promise<Added> {
  if (wait) return addWait(sb, fixture(name));
  const r = await taste(sb, ["add", fixture(name), "--json"]);
  const j = r.json();
  return { uid: j.uid, id: j.id, file: j.path };
}

export async function getFrame(sb: Sandbox, uid: string): Promise<any> {
  return (await taste(sb, ["get", uid, "--json", "--body"])).json();
}
