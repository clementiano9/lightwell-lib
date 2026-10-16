import type { Ctx } from "../ctx.ts";

// `taste mcp`: stdio MCP server for Claude Code and other harnesses (PRD 5.16). Runs until the harness closes stdin.
export default async function mcp(ctx: Ctx): Promise<number> {
  const { serve } = await import("../../mcp/server.ts");
  await serve(ctx.paths);
  return 0;
}
