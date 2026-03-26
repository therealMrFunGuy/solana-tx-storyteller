#!/usr/bin/env node
/**
 * Solana Transaction Storyteller MCP Server
 *
 * Narrates what happened in a Solana transaction: swaps, transfers,
 * NFT events, staking, and more. Returns human-readable play-by-play.
 * Requires HELIUS_API_KEY env var.
 *
 * Supports both stdio (local) and Streamable HTTP (cloud) transports.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

import { narrateTransaction } from "./tools/tx-storyteller.js";

const server = new McpServer({
  name: "solana-tx-storyteller",
  version: "1.0.0",
});

server.tool(
  "solana_tx_storyteller",
  "Narrate what happened in a Solana transaction: swaps, transfers, NFT events, staking, and more. Returns a human-readable play-by-play. Requires HELIUS_API_KEY env var.",
  {
    transaction_signature: z.string().describe("Solana transaction signature (base58)"),
  },
  async ({ transaction_signature }) => {
    try {
      const result = await narrateTransaction(transaction_signature);
      return { content: [{ type: "text", text: result }] };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error narrating transaction: ${message}` }], isError: true };
    }
  }
);

async function main() {
  const port = process.env.PORT;

  if (port) {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
    });

    await server.connect(transport);

    const httpServer = createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

      if (url.pathname === "/health" || url.pathname === "/") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", server: "solana-tx-storyteller" }));
        return;
      }

      if (url.pathname === "/mcp") {
        transport.handleRequest(req, res);
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    httpServer.listen(Number(port), "0.0.0.0", () => {
      console.error(`Solana TX Storyteller MCP server listening on port ${port}`);
    });
  } else {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("Solana TX Storyteller MCP server running on stdio");
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
