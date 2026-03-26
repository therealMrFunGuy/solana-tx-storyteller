/**
 * Known Solana program IDs and token mints for human-readable labeling.
 */
export declare const KNOWN_PROGRAMS: Record<string, string>;
export declare const KNOWN_TOKENS: Record<string, {
    symbol: string;
    decimals: number;
}>;
export declare function identifyProgram(programId: string): string;
export declare function identifyToken(mint: string): {
    symbol: string;
    decimals: number | null;
};
//# sourceMappingURL=known-programs.d.ts.map