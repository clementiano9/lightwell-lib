// The cloud switch a group file may carry. "off" always wins; "on" counts as on for members the owner did not stop. Both still need config.cloud.enabled.
import { readStrip } from "./edit.ts";
import { listStripFiles } from "./library.ts";
import type { Paths } from "./paths.ts";
import type { FM } from "./schema.ts";

export function groupCloud(paths: Paths): Map<string, "on" | "off"> {
  const out = new Map<string, "on" | "off">();
  for (const name of listStripFiles(paths)) {
    const slug = name.replace(/\.md$/, "");
    const cloud = readStrip(paths, slug)?.fm.cloud;
    if (cloud === "on" || cloud === "off") out.set(slug, cloud);
  }
  return out;
}

export type CloudChoice = "yes" | "no" | "group-off";

export function cloudChoice(groups: ReadonlyMap<string, "on" | "off">, fm: FM): CloudChoice {
  const mine = (Array.isArray(fm.strips) ? (fm.strips as string[]) : []).map((s) => groups.get(s));
  if (mine.includes("off")) return "group-off";
  if (fm.cloud === "on") return "yes";
  if (fm.cloud_by === "owner") return "no";
  // A frame that was returned once is not sent again because of a group, even if it was switched off since.
  return mine.includes("on") && fm.cloud === "off" && fm.enrich?.stages?.cloud !== "ok" ? "yes" : "no";
}

export const wantsCloud = (c: CloudChoice): boolean => c === "yes";
