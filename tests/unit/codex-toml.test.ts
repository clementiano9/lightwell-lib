// @dr DR-31
import { describe, expect, test } from "bun:test";
import { definesMcpServersAtRoot, tomlBlock } from "../../src/install/codex.ts";

describe("codex config.toml block", () => {
  test("the block parses and carries command and args for any path", () => {
    for (const bin of ["/usr/local/bin/taste", "/Users/a b/bin/taste", '/odd/"quoted"/taste', "/back\\slash/taste", "/üñí/taste"]) {
      const parsed = Bun.TOML.parse(tomlBlock(bin)) as any;
      expect(parsed.mcp_servers.lightwell.command).toBe(bin);
      expect(parsed.mcp_servers.lightwell.args).toEqual(["mcp"]);
    }
  });

  test("the block is delimited by comment markers on their own lines", () => {
    const lines = tomlBlock("/x/taste").split("\n");
    expect(lines[0]).toMatch(/^# lightwell:start v1 \(managed by `taste install codex`; edits inside are replaced\)$/);
    expect(lines.at(-2)).toBe("# lightwell:end");
    expect(lines.at(-1)).toBe("");
  });

  test("an inline or dotted mcp_servers at the top of the file is spotted, a table of that name is not", () => {
    expect(definesMcpServersAtRoot('mcp_servers = { a = { command = "x" } }\n')).toBe(true);
    expect(definesMcpServersAtRoot('model = "x"\nmcp_servers.a.command = "x"\n')).toBe(true);
    expect(definesMcpServersAtRoot('# mcp_servers = 1\nmodel = "x"\n[mcp_servers.a]\ncommand = "x"\n')).toBe(false);
    expect(definesMcpServersAtRoot('[projects]\nmcp_servers = 1\n')).toBe(false);
    expect(definesMcpServersAtRoot("")).toBe(false);
  });
});
