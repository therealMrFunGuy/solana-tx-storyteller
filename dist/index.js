#!/usr/bin/env node
/**
 * Solana Transaction Storyteller MCP Server
 *
 * Narrates what happened in a Solana transaction: swaps, transfers,
 * NFT events, staking, and more. Returns human-readable play-by-play.
 * Requires HELIUS_API_KEY env var.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { narrateTransaction } from "./tools/tx-storyteller.js";
const server = new McpServer({
    name: "solana-tx-storyteller",
    version: "1.0.0",
});
server.tool("solana_tx_storyteller", "Narrate what happened in a Solana transaction: swaps, transfers, NFT events, staking, and more. Returns a human-readable play-by-play. Requires HELIUS_API_KEY env var.", {
    transaction_signature: z.string().describe("Solana transaction signature (base58)"),
}, async ({ transaction_signature }) => {
    try {
        const result = await narrateTransaction(transaction_signature);
        return { content: [{ type: "text", text: result }] };
    }
    catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `Error narrating transaction: ${message}` }], isError: true };
    }
});
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("Solana TX Storyteller MCP server running on stdio");
}
main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map