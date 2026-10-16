import { loadConfig } from "../../core/config.ts";
import { Skip, type StageDef } from "../context.ts";

// Opt-in only (PRD 5.10 stage 10). The Anthropic call is not built yet, so a frame with `cloud: on`
// is recorded as skipped and never leaves the Mac.
export const cloud: StageDef = {
  name: "cloud",
  timeoutMs: 30_000,
  uses: ["tags", "summary"],
  async run(ctx) {
    if (!loadConfig(ctx.paths).config.cloud.enabled) throw new Skip("cloud-off");
    throw new Skip("cloud-not-built");
  },
};
