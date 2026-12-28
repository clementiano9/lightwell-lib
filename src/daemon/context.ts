import type { Database } from "bun:sqlite";
import type { Config } from "../core/config.ts";
import type { Enricher } from "../core/enrich-iface.ts";
import type { Paths } from "../core/paths.ts";

export interface QueueStatus {
  retry: number;
  stuck: number;
  enrich: number;
}

// Everything a route handler may use. One long-lived cache handle serves the whole daemon.
export interface Daemon {
  paths: Paths;
  port: number;
  startedAt: number;
  version: string;
  db: Database;
  appDir: string | null;
  enricher: Enricher | null;
  // Sentence vector from a resident embedding process; null when the helper is missing. Used by the second stage of the design gate.
  embed(text: string): Promise<Float32Array | null>;
  config(): Config;
  token(): string;
  now(): Date;
  emit(event: string, data?: Record<string, unknown>): void;
  log(message: string): void;
  // Brings the cache in line with the files unless that already happened in the last `maxAgeMs`.
  syncIfStale(maxAgeMs?: number): void;
  // Refreshes one frame's cache row after the daemon wrote it.
  indexRel(rel: string): void;
  // A frame or strip changed: rebuild INDEX.md and PATCH.md soon and give the worker a look.
  onLibraryChanged(): void;
  wakeWorker(): void;
  // Develops these frames again soon, such as members of a group whose cloud switch was just turned on.
  queueFrames(rels: readonly string[]): void;
  queueStatus(): QueueStatus;
  idempotency: Map<string, { at: number; status: number; body: unknown }>;
}
