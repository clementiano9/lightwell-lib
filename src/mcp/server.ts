import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Paths } from "../core/paths.ts";
import { VERSION } from "../version.ts";
import { getReference, searchReferences, type ToolResult } from "./tools.ts";
import { GET_DESCRIPTION, GET_INPUT_SCHEMA, INSTRUCTIONS, SEARCH_DESCRIPTION, SEARCH_INPUT_SCHEMA, SEARCH_OUTPUT_SCHEMA, SERVER_NAME } from "./text.ts";

export const TOOLS = [
  { name: "search_references", description: SEARCH_DESCRIPTION, inputSchema: SEARCH_INPUT_SCHEMA, outputSchema: SEARCH_OUTPUT_SCHEMA },
  { name: "get_reference", description: GET_DESCRIPTION, inputSchema: GET_INPUT_SCHEMA },
];

export function createServer(paths: Paths): Server {
  const server = new Server({ name: SERVER_NAME, version: VERSION }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS as unknown as Array<Record<string, unknown>> }) as never);
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    let result: ToolResult;
    try {
      if (name === "search_references") result = await searchReferences(paths, args ?? {});
      else if (name === "get_reference") result = await getReference(paths, args ?? {});
      else result = { content: [{ type: "text", text: `unknown tool: ${name}` }], isError: true };
    } catch (e) {
      result = { content: [{ type: "text", text: `error: ${(e as Error).message}` }], isError: true };
    }
    return result as never;
  });
  return server;
}

// Stdio server. Nothing but protocol messages may reach stdout.
export async function serve(paths: Paths): Promise<void> {
  const server = createServer(paths);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  await new Promise<void>((resolve) => {
    server.onclose = () => resolve();
    process.stdin.on("end", () => resolve());
  });
}
