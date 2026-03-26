/**
 * Shared Helius RPC/API client.
 * Reads HELIUS_API_KEY from the environment and constructs RPC + REST URLs.
 */
/**
 * Send a JSON-RPC request to the Helius RPC endpoint.
 */
export declare function rpc(method: string, params?: unknown): Promise<unknown>;
/**
 * Call the Helius Enhanced Transactions (parse) REST API.
 */
export declare function fetchEnhancedTransaction(signature: string): Promise<Record<string, unknown> | null>;
/**
 * Standard Solana getTransaction RPC call with jsonParsed encoding.
 */
export declare function fetchRawTransaction(signature: string): Promise<Record<string, unknown> | null>;
//# sourceMappingURL=helius.d.ts.map