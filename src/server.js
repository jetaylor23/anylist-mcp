import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import dotenv from "dotenv";
import AnyListClient from "./anylist-client.js";
import { registerAllTools } from "./tools/index.js";

dotenv.config();

// Redirect stdout logging to stderr so it doesn't corrupt the stdio protocol
console.log = console.error;
console.info = console.error;

const anylistClient = new AnyListClient();

const server = new McpServer({
  name: "anylist-mcp-server",
  version: "1.9.7",
});

registerAllTools(server, () => anylistClient);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Anylist MCP Server running on stdio");

  // Exit when the MCP client goes away (stdin closes) or asks us to stop, so
  // the server never lingers with an open AnyList session after its client
  // has crashed or been killed.
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await anylistClient.disconnect();
    } catch {
      // Exiting anyway; the error is already logged by disconnect().
    }
    process.exit(0);
  };
  process.stdin.on("end", shutdown);
  process.stdin.on("close", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});
