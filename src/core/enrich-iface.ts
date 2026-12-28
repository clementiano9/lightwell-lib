import type { Database } from "bun:sqlite";
import type { Paths } from "./paths.ts";

// What the daemon needs from the enrichment pipeline. With none attached, frames stay latent.
export interface Enricher {
  readonly name: string;
  // Runs the pipeline for one frame (library-relative path) and writes the results into the frame file.
  enrich(paths: Paths, rel: string, ctx: { db: Database }): Promise<void>;
  // Frames the pipeline still owes work (never finished, or an older enrichment version); scanned at start-up.
  pending?(paths: Paths, db: Database): string[];
  // Makes the vectors the cache lacks, without writing a frame or running another stage.
  backfill?(paths: Paths, db: Database, opts: { stopped: () => boolean }): Promise<number>;
  // Downloads full media after the owner confirmed it (DR-14).
  fullMedia?(paths: Paths, rel: string): Promise<void>;
  // Frames with a stage that failed or was skipped for a missing tool (what `taste reindex --enrich-missing` retries).
  stuck?(paths: Paths, db: Database): string[];
  // Runs those stages again and says where the frame ended up; `failed` means a stage still ends in an error.
  retry?(paths: Paths, rel: string, ctx: { db: Database }): Promise<{ done: boolean; state: string; failed: boolean }>;
}
