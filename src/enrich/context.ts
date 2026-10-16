import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { BodyParts } from "../core/frame.ts";
import type { Paths } from "../core/paths.ts";
import type { FM } from "../core/schema.ts";
import type { NetCounter } from "../net/fetch.ts";

export type Env = Record<string, string | undefined>;

// A stage that has nothing to do, or cannot run here, ends with skip:<reason>. It is never an error.
export class Skip extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}

export const STAGE_ORDER = ["meta", "thumb", "palette", "ocr", "labels", "transcript", "tags", "summary", "vector"] as const;
export type StageName = (typeof STAGE_ORDER)[number] | "cloud";

// Order of keys in `enrich.stages` on disk (PRD 5.5).
export const CANONICAL_ORDER: readonly string[] = ["meta", "thumb", "palette", "ocr", "labels", "vector", "transcript", "tags", "summary", "cloud"];

export interface LabelCandidate {
  label: string;
  conf: number;
}

// Values one stage hands to a later stage inside a single run. Nothing here is persisted.
export interface Scratch {
  ocrText?: string;
  largeType?: boolean;
  wordmark?: boolean;
  labels?: LabelCandidate[];
  ytTags?: string[];
}

export interface StageContext {
  paths: Paths;
  env: Env;
  file: string;
  rel: string;
  id: string;
  uid: string;
  fm: FM;
  parts: BodyParts;
  assetDir: string;
  tmpDir: string;
  scratch: Scratch;
  net: NetCounter;
  db: Database;
}

export interface StageOutput {
  status?: string;
  patch?: FM;
  body?: (parts: BodyParts) => void;
}

export interface StageDef {
  name: StageName;
  timeoutMs: number;
  // Stages whose output this one reads: if any of them ran in this pass, this one runs again.
  uses: readonly StageName[];
  // Stages whose in-run scratch values this one needs; they run first when it runs alone.
  scratchFrom?: readonly StageName[];
  run(ctx: StageContext): Promise<StageOutput>;
}

export const isFile = (fm: FM): boolean => typeof fm.assets?.original === "string" && fm.assets.original !== "";
export const isImageFrame = (fm: FM): boolean => (fm.type === "image" || fm.type === "screenshot") && isFile(fm);
export const isVideoFile = (fm: FM): boolean => fm.type === "video" && isFile(fm);
export const isAudioFile = (fm: FM): boolean => (fm.type === "audio" || fm.type === "voice") && isFile(fm);

export function originalPath(ctx: StageContext): string | null {
  if (!isFile(ctx.fm)) return null;
  const p = join(ctx.paths.library, ctx.fm.assets.original);
  return existsSync(p) ? p : null;
}

export function thumbPath(ctx: StageContext): string | null {
  const rel = ctx.fm.assets?.thumb;
  if (typeof rel !== "string" || rel === "") return null;
  const p = join(ctx.paths.library, rel);
  return existsSync(p) ? p : null;
}

// What vision tools look at: the original image when there is one (full resolution text), else the thumbnail.
export function pixelSource(ctx: StageContext): string | null {
  return (isImageFrame(ctx.fm) ? originalPath(ctx) : null) ?? thumbPath(ctx);
}

// For scene-level vision (labels, look-alike vectors): the thumbnail is enough and much cheaper to decode than a large original.
export function scenePixels(ctx: StageContext): string | null {
  return thumbPath(ctx) ?? (isImageFrame(ctx.fm) ? originalPath(ctx) : null);
}

export const slugReason = (s: string): string =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "failed";
