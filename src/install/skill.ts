import { existsSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import skillTemplate from "../../templates/skill/SKILL.md" with { type: "text" };
import { writeKeepingMode } from "./merge-json.ts";

// The text of ~/.claude/skills/lightwell/SKILL.md (PRD 5.17), compiled into the binary.
export const SKILL_TEXT: string = skillTemplate.endsWith("\n") ? skillTemplate : skillTemplate + "\n";
export const SKILL_NAME = "lightwell";

export const skillFile = (skillsDir: string): string => join(skillsDir, SKILL_NAME, "SKILL.md");

// A SKILL.md is ours when its front matter names the skill `lightwell`.
export const isLightwellSkill = (text: string): boolean => /^---\r?\n(?:[^\n]*\n)*?name:\s*lightwell\s*\r?\n/.test(text);

export function writeSkill(skillsDir: string, text: string = SKILL_TEXT): void {
  writeKeepingMode(skillFile(skillsDir), text);
}

// Deletes the skill file and its folder when nothing else lives there. Returns false when there was nothing of ours.
export function removeSkill(skillsDir: string): boolean {
  const file = skillFile(skillsDir);
  if (!existsSync(file) || !isLightwellSkill(readFileSync(file, "utf8"))) return false;
  unlinkSync(file);
  const dir = join(skillsDir, SKILL_NAME);
  try {
    if (readdirSync(dir).length === 0) rmdirSync(dir);
  } catch {
    /* the folder holds other files: leave it */
  }
  return true;
}
