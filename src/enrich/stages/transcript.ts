import { CAPS, capText } from "../body.ts";
import { probeSpeech, startSpeechInstallOnce } from "../../core/speech.ts";
import { Skip, isAudioFile, originalPath, type StageDef } from "../context.ts";
import { json, runTool } from "../tools.ts";

export const transcript: StageDef = {
  name: "transcript",
  timeoutMs: 120_000,
  uses: [],
  async run(ctx) {
    if (!isAudioFile(ctx.fm)) throw new Skip("not-audio");
    const src = originalPath(ctx);
    if (!src) throw new Error("original-missing");
    const r = await runTool("lightwell-vision", ["transcribe", src], { timeoutMs: 120_000, env: ctx.env });
    if (r.code === 5) {
      const speech = await probeSpeech(ctx.env);
      if (speech.status === "model-missing" && startSpeechInstallOnce(ctx.paths, ctx.env) !== "blocked") throw new Skip("speech-unavailable-model-downloading");
      throw new Skip("speech-unavailable");
    }
    if (r.code === 4) throw new Skip("unreadable-audio");
    if (r.code !== 0) throw new Error(r.timedOut ? "timeout" : `vision-exit-${r.code}`);
    const said = capText(String(json<{ text?: string }>(r).text ?? ""), CAPS.transcript);
    return {
      status: "ok",
      body: (p) => {
        p.transcript = said;
      },
    };
  },
};
