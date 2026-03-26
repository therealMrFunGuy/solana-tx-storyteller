/**
 * Solana Transaction Storyteller tool.
 * Fetches a transaction via Helius Enhanced API + standard RPC,
 * then produces a human-readable narration of what happened on-chain.
 */

import { fetchEnhancedTransaction, fetchRawTransaction } from "../utils/helius.js";
import { identifyProgram, identifyToken } from "../utils/known-programs.js";

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function shortAddr(a: string | undefined | null): string {
  if (!a) return "_unknown_";
  return `\`${a.slice(0, 4)}...${a.slice(-4)}\``;
}

function formatSol(lamports: number): string {
  const sol = lamports / 1e9;
  if (sol >= 1) return `${sol.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 })} SOL`;
  return `${sol.toFixed(6)} SOL`;
}

function formatTokenAmount(rawAmount: number, decimals: number | null, symbol: string): string {
  const dec = decimals ?? 0;
  const val = rawAmount / 10 ** dec;
  if (val >= 1_000_000) return `${val.toLocaleString("en-US", { maximumFractionDigits: 0 })} ${symbol}`;
  if (val >= 1) return `${val.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 })} ${symbol}`;
  return `${val.toFixed(6)} ${symbol}`;
}

function formatTimestamp(blockTime: number | null | undefined): string {
  if (!blockTime) return "unknown time";
  const dt = new Date(blockTime * 1000);
  return dt.toUTCString();
}

// ---------------------------------------------------------------------------
// Enhanced transaction narration (Helius parsed)
// ---------------------------------------------------------------------------

function hasMultipleTokenMovements(tx: Record<string, unknown>): boolean {
  const tokenXfers = (tx.tokenTransfers as Array<Record<string, unknown>>) ?? [];
  const mints = new Set(tokenXfers.map((xf) => xf.mint as string));
  return mints.size >= 2;
}

function narrateSwap(tx: Record<string, unknown>, lines: string[]): void {
  const events = (tx.events as Record<string, unknown>) ?? {};
  const swapEvt = (events.swap as Record<string, unknown>) ?? {};

  const tokenInputs = (swapEvt.tokenInputs as Array<Record<string, unknown>>) ?? [];
  const tokenOutputs = (swapEvt.tokenOutputs as Array<Record<string, unknown>>) ?? [];
  const nativeInput = swapEvt.nativeInput as Record<string, unknown> | undefined;
  const nativeOutput = swapEvt.nativeOutput as Record<string, unknown> | undefined;
  const feePayer = (tx.feePayer as string) ?? "";

  lines.push("### ⚡ SWAP DETECTED");
  lines.push("");

  // What went in
  const inParts: string[] = [];
  if (nativeInput) {
    const amt = Number(nativeInput.amount ?? 0);
    inParts.push(`🟥 **${formatSol(amt)}**`);
  }
  for (const ti of tokenInputs) {
    const mint = (ti.mint as string) ?? "";
    const rawAmt = (ti.rawTokenAmount as Record<string, unknown>) ?? {};
    const raw = Number(rawAmt.tokenAmount ?? 0);
    const dec = Number(rawAmt.decimals ?? 0);
    const { symbol } = identifyToken(mint);
    inParts.push(`🟥 **${formatTokenAmount(raw, dec, symbol)}**`);
  }

  // What came out
  const outParts: string[] = [];
  if (nativeOutput) {
    const amt = Number(nativeOutput.amount ?? 0);
    outParts.push(`🟩 **${formatSol(amt)}**`);
  }
  for (const to of tokenOutputs) {
    const mint = (to.mint as string) ?? "";
    const rawAmt = (to.rawTokenAmount as Record<string, unknown>) ?? {};
    const raw = Number(rawAmt.tokenAmount ?? 0);
    const dec = Number(rawAmt.decimals ?? 0);
    const { symbol } = identifyToken(mint);
    outParts.push(`🟩 **${formatTokenAmount(raw, dec, symbol)}**`);
  }

  // Fallback: reconstruct from tokenTransfers
  if (inParts.length === 0 && outParts.length === 0) {
    const tokenXfers = (tx.tokenTransfers as Array<Record<string, unknown>>) ?? [];
    const nativeXfers = (tx.nativeTransfers as Array<Record<string, unknown>>) ?? [];

    for (const xf of tokenXfers) {
      const mint = (xf.mint as string) ?? "";
      const raw = Number(xf.tokenAmount ?? 0);
      const src = (xf.fromUserAccount as string) ?? "";
      const dst = (xf.toUserAccount as string) ?? "";
      const { symbol, decimals } = identifyToken(mint);
      let amtStr: string;
      if (decimals !== null) {
        amtStr = formatTokenAmount(Math.round(raw * 10 ** decimals), decimals, symbol);
      } else {
        amtStr = `${raw} ${symbol}`;
      }
      if (src === feePayer) {
        inParts.push(`🟥 **${amtStr}**`);
      } else if (dst === feePayer) {
        outParts.push(`🟩 **${amtStr}**`);
      }
    }

    for (const xf of nativeXfers) {
      const amt = Number(xf.amount ?? 0);
      const src = (xf.fromUserAccount as string) ?? "";
      const dst = (xf.toUserAccount as string) ?? "";
      if (amt > 10000) {
        if (src === feePayer) inParts.push(`🟥 **${formatSol(amt)}**`);
        else if (dst === feePayer) outParts.push(`🟩 **${formatSol(amt)}**`);
      }
    }
  }

  lines.push(`- **Player:** ${shortAddr(feePayer)}`);
  lines.push(`- **Sold:** ${inParts.length > 0 ? inParts.join(", ") : "_nothing visible_"}`);
  lines.push(`- **Got:** ${outParts.length > 0 ? outParts.join(", ") : "_nothing visible_"}`);
  lines.push("");

  const innerSwaps = (swapEvt.innerSwaps as Array<Record<string, unknown>>) ?? [];
  if (innerSwaps.length > 0) {
    lines.push(`**Route:** ${innerSwaps.length} hop(s)`);
    lines.push("");
    for (let i = 0; i < innerSwaps.length; i++) {
      const hop = innerSwaps[i];
      const progInfo = (hop.programInfo as Record<string, unknown>) ?? {};
      const prog = (progInfo.source as string) ?? "unknown";
      const tIn = (hop.tokenInputs as Array<Record<string, unknown>>) ?? [];
      const tOut = (hop.tokenOutputs as Array<Record<string, unknown>>) ?? [];
      let inStr = "";
      let outStr = "";
      if (tIn.length > 0) {
        const m = (tIn[0].mint as string) ?? "";
        const { symbol } = identifyToken(m);
        const rawAmt = (tIn[0].rawTokenAmount as Record<string, unknown>) ?? {};
        const raw = Number(rawAmt.tokenAmount ?? 0);
        const dec = Number(rawAmt.decimals ?? 0);
        inStr = formatTokenAmount(raw, dec, symbol);
      }
      if (tOut.length > 0) {
        const m = (tOut[0].mint as string) ?? "";
        const { symbol } = identifyToken(m);
        const rawAmt = (tOut[0].rawTokenAmount as Record<string, unknown>) ?? {};
        const raw = Number(rawAmt.tokenAmount ?? 0);
        const dec = Number(rawAmt.decimals ?? 0);
        outStr = formatTokenAmount(raw, dec, symbol);
      }
      lines.push(`${i + 1}. **${prog}**: ${inStr} → ${outStr}`);
    }
    lines.push("");
  }
}

function narrateTransfer(tx: Record<string, unknown>, lines: string[]): void {
  const nativeXfers = (tx.nativeTransfers as Array<Record<string, unknown>>) ?? [];
  const tokenXfers = (tx.tokenTransfers as Array<Record<string, unknown>>) ?? [];

  lines.push("### 💰 TRANSFER ON THE MOVE");
  lines.push("");

  for (const xf of nativeXfers) {
    const amt = Number(xf.amount ?? 0);
    const src = (xf.fromUserAccount as string) ?? "";
    const dst = (xf.toUserAccount as string) ?? "";
    if (amt > 0) {
      lines.push(`- ${shortAddr(src)} sent **${formatSol(amt)}** to ${shortAddr(dst)}`);
    }
  }

  for (const xf of tokenXfers) {
    const mint = (xf.mint as string) ?? "";
    const raw = Number(xf.tokenAmount ?? 0);
    const src = (xf.fromUserAccount as string) ?? "";
    const dst = (xf.toUserAccount as string) ?? "";
    const { symbol, decimals } = identifyToken(mint);
    let amtStr: string;
    if (decimals !== null) {
      amtStr = formatTokenAmount(Math.round(raw * 10 ** decimals), decimals, symbol);
    } else {
      amtStr = `${raw} ${symbol}`;
    }
    lines.push(`- ${shortAddr(src)} sent **${amtStr}** to ${shortAddr(dst)}`);
  }

  lines.push("");
}

function narrateNft(tx: Record<string, unknown>, lines: string[]): void {
  const txType = (tx.type as string) ?? "";
  const events = (tx.events as Record<string, unknown>) ?? {};
  const nftEvt = (events.nft as Record<string, unknown>) ?? {};

  const emojiMap: Record<string, string> = {
    NFT_SALE: "🏷️ NFT SALE",
    NFT_LISTING: "📢 NFT LISTED",
    NFT_BID: "🙋 NFT BID",
    NFT_MINT: "✨ NFT MINTED",
    NFT_CANCEL_LISTING: "❌ LISTING CANCELLED",
    COMPRESSED_NFT_MINT: "🌿 COMPRESSED NFT MINTED",
  };
  const headline = emojiMap[txType] ?? `🖼️ ${txType}`;
  lines.push(`### ${headline}`);
  lines.push("");

  if (Object.keys(nftEvt).length > 0) {
    const seller = (nftEvt.seller as string) ?? "";
    const buyer = (nftEvt.buyer as string) ?? "";
    const amount = Number(nftEvt.amount ?? 0);
    const nftsList = (nftEvt.nfts as Array<Record<string, unknown>>) ?? [];
    const nftName = nftsList.length > 0 ? ((nftsList[0].name as string) ?? "Unknown NFT") : "Unknown NFT";

    if (txType === "NFT_SALE" && buyer && seller) {
      lines.push(`- **NFT:** ${nftName}`);
      lines.push(`- ${shortAddr(buyer)} bought it from ${shortAddr(seller)}`);
      lines.push(`- **Price:** ${formatSol(amount)}`);
    } else if (txType === "NFT_MINT") {
      lines.push(`- **NFT:** ${nftName}`);
      lines.push(`- Freshly minted by ${shortAddr(buyer || (tx.feePayer as string) || "")}`);
    } else if (txType === "NFT_LISTING") {
      lines.push(`- **NFT:** ${nftName}`);
      lines.push(`- Listed by ${shortAddr(seller || (tx.feePayer as string) || "")}`);
      if (amount) lines.push(`- **Asking:** ${formatSol(amount)}`);
    } else {
      lines.push(`- NFT event involving ${shortAddr((tx.feePayer as string) ?? "")}`);
    }
  } else {
    lines.push("- NFT event -- details in the raw data");
  }

  lines.push("");
}

function narrateStake(tx: Record<string, unknown>, lines: string[]): void {
  const txType = (tx.type as string) ?? "";
  const feePayer = (tx.feePayer as string) ?? "";

  if (txType === "STAKE_SOL") {
    lines.push("### 🔒 STAKING SOL");
    lines.push("");
    lines.push(`${shortAddr(feePayer)} is locking up SOL for network security!`);
  } else {
    lines.push("### 🔓 UNSTAKING SOL");
    lines.push("");
    lines.push(`${shortAddr(feePayer)} is pulling their SOL out!`);
  }

  const nativeXfers = (tx.nativeTransfers as Array<Record<string, unknown>>) ?? [];
  for (const xf of nativeXfers) {
    const amt = Number(xf.amount ?? 0);
    if (amt > 0) {
      lines.push(`- **Amount:** ${formatSol(amt)}`);
      break;
    }
  }
  lines.push("");
}

function narrateGeneric(tx: Record<string, unknown>, lines: string[]): void {
  const feePayer = (tx.feePayer as string) ?? "";
  const nativeXfers = (tx.nativeTransfers as Array<Record<string, unknown>>) ?? [];
  const tokenXfers = (tx.tokenTransfers as Array<Record<string, unknown>>) ?? [];

  lines.push("### 🔮 ON-CHAIN ACTION DETECTED");
  lines.push("");
  lines.push(`**Initiated by:** ${shortAddr(feePayer)}`);
  lines.push("");

  if (nativeXfers.length > 0) {
    lines.push("**SOL movements:**");
    for (const xf of nativeXfers) {
      const amt = Number(xf.amount ?? 0);
      const src = (xf.fromUserAccount as string) ?? "";
      const dst = (xf.toUserAccount as string) ?? "";
      if (amt > 0) {
        lines.push(`- ${shortAddr(src)} → ${shortAddr(dst)}: ${formatSol(amt)}`);
      }
    }
    lines.push("");
  }

  if (tokenXfers.length > 0) {
    lines.push("**Token movements:**");
    for (const xf of tokenXfers) {
      const mint = (xf.mint as string) ?? "";
      const raw = Number(xf.tokenAmount ?? 0);
      const src = (xf.fromUserAccount as string) ?? "";
      const dst = (xf.toUserAccount as string) ?? "";
      const { symbol } = identifyToken(mint);
      lines.push(`- ${shortAddr(src)} → ${shortAddr(dst)}: ${raw} ${symbol}`);
    }
    lines.push("");
  }
}

function narrateEnhanced(tx: Record<string, unknown>): string {
  const lines: string[] = [];
  const txType = (tx.type as string) ?? "UNKNOWN";
  const source = (tx.source as string) ?? "UNKNOWN";
  const feePayer = (tx.feePayer as string) ?? "";
  const fee = Number(tx.fee ?? 0);
  const ts = tx.timestamp as number | undefined;
  const sig = (tx.signature as string) ?? "";
  const desc = (tx.description as string) ?? "";

  // Header
  lines.push("# Solana Transaction Story");
  lines.push("");
  lines.push("| Field | Value |");
  lines.push("|-------|-------|");
  lines.push(`| **When** | ${formatTimestamp(ts)} |`);
  lines.push(`| **Signature** | \`${sig.slice(0, 20)}...${sig.slice(-8)}\` |`);
  lines.push(`| **Platform** | ${source} |`);
  lines.push(`| **Type** | ${txType} |`);
  lines.push("");

  if (desc) {
    lines.push(`> **Official description:** ${desc}`);
    lines.push("");
  }

  // Heuristic: if type is UNKNOWN but source is a DEX, treat as SWAP
  const dexSources = new Set(["JUPITER", "RAYDIUM", "ORCA", "METEORA", "LIFINITY", "PHOENIX"]);
  const isLikelySwap = txType === "UNKNOWN" && (dexSources.has(source) || hasMultipleTokenMovements(tx));

  if (txType === "SWAP" || isLikelySwap) {
    if (isLikelySwap) {
      lines.push("_(Detected as swap from DEX context)_");
      lines.push("");
    }
    narrateSwap(tx, lines);
  } else if (txType === "TRANSFER") {
    narrateTransfer(tx, lines);
  } else if (["NFT_SALE", "NFT_LISTING", "NFT_BID", "NFT_MINT", "NFT_CANCEL_LISTING", "COMPRESSED_NFT_MINT"].includes(txType)) {
    narrateNft(tx, lines);
  } else if (txType === "STAKE_SOL" || txType === "UNSTAKE_SOL") {
    narrateStake(tx, lines);
  } else {
    narrateGeneric(tx, lines);
  }

  // Fee
  lines.push(`**Gas fee:** ${formatSol(fee)} paid by ${shortAddr(feePayer)}`);
  lines.push("");

  // Programs involved
  const instructions = (tx.instructions as Array<Record<string, unknown>>) ?? [];
  const programsSeen = new Set<string>();
  for (const instr of instructions) {
    const pid = (instr.programId as string) ?? "";
    if (pid) programsSeen.add(pid);
  }
  const events = (tx.events as Record<string, unknown>) ?? {};
  const swapEvt = (events.swap as Record<string, unknown>) ?? {};
  const innerSwaps = (swapEvt.innerSwaps as Array<Record<string, unknown>>) ?? [];
  for (const evt of innerSwaps) {
    const progInfo = (evt.programInfo as Record<string, unknown>) ?? {};
    const pid = (progInfo.programId as string) ?? "";
    if (pid) programsSeen.add(pid);
  }

  if (programsSeen.size > 0) {
    lines.push("### Programs Involved");
    lines.push("");
    for (const pid of [...programsSeen].sort()) {
      const label = identifyProgram(pid);
      lines.push(`- **${label}** (\`${pid.slice(0, 16)}...\`)`);
    }
    lines.push("");
  }

  lines.push("---");
  lines.push("_And THAT, folks, is what happened on-chain!_");

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Raw transaction fallback narration
// ---------------------------------------------------------------------------

function narrateRaw(tx: Record<string, unknown>): string {
  const lines: string[] = [];
  const meta = (tx.meta as Record<string, unknown>) ?? {};
  const blockTime = tx.blockTime as number | undefined;
  const slot = Number(tx.slot ?? 0);
  const message = ((tx.transaction as Record<string, unknown>) ?? {}).message as Record<string, unknown> ?? {};

  const fee = Number(meta.fee ?? 0);
  const err = meta.err;
  const accountKeys = (message.accountKeys as Array<Record<string, unknown> | string>) ?? [];

  let feePayer = "";
  if (accountKeys.length > 0) {
    const first = accountKeys[0];
    feePayer = typeof first === "string" ? first : ((first.pubkey as string) ?? "");
  }

  lines.push("# Solana Transaction Story");
  lines.push("_(Standard RPC mode -- no enhanced parsing)_");
  lines.push("");

  // Status
  if (err) {
    lines.push(`**❌ TRANSACTION FAILED!** Error: ${JSON.stringify(err)}`);
  } else {
    lines.push("**✅ TRANSACTION SUCCEEDED!**");
  }
  lines.push("");

  lines.push("| Field | Value |");
  lines.push("|-------|-------|");
  lines.push(`| **When** | ${formatTimestamp(blockTime)} |`);
  lines.push(`| **Slot** | ${slot} |`);
  lines.push(`| **Fee Payer** | ${shortAddr(feePayer)} |`);
  lines.push(`| **Fee** | ${formatSol(fee)} |`);
  lines.push("");

  // Balance changes
  const preBalances = (meta.preBalances as number[]) ?? [];
  const postBalances = (meta.postBalances as number[]) ?? [];
  if (preBalances.length > 0 && postBalances.length > 0) {
    const changes: Array<{ acct: string; diff: number }> = [];
    for (let i = 0; i < Math.min(preBalances.length, postBalances.length); i++) {
      const diff = postBalances[i] - preBalances[i];
      if (diff !== 0 && i < accountKeys.length) {
        const acctRaw = accountKeys[i];
        const acct = typeof acctRaw === "string" ? acctRaw : ((acctRaw.pubkey as string) ?? "");
        changes.push({ acct, diff });
      }
    }

    if (changes.length > 0) {
      lines.push("### SOL Balance Changes");
      lines.push("");
      for (const { acct, diff } of changes) {
        const sign = diff > 0 ? "+" : "";
        lines.push(`- ${shortAddr(acct)}: ${sign}${formatSol(diff)}`);
      }
      lines.push("");
    }
  }

  // Token balance changes
  const preToken = (meta.preTokenBalances as Array<Record<string, unknown>>) ?? [];
  const postToken = (meta.postTokenBalances as Array<Record<string, unknown>>) ?? [];
  if (preToken.length > 0 || postToken.length > 0) {
    const preMap = new Map<string, number>();
    for (const tb of preToken) {
      const key = `${tb.accountIndex}:${tb.mint}`;
      const uiAmt = (tb.uiTokenAmount as Record<string, unknown>) ?? {};
      preMap.set(key, Number(uiAmt.uiAmount ?? 0) || 0);
    }
    const postMap = new Map<string, number>();
    for (const tb of postToken) {
      const key = `${tb.accountIndex}:${tb.mint}`;
      const uiAmt = (tb.uiTokenAmount as Record<string, unknown>) ?? {};
      postMap.set(key, Number(uiAmt.uiAmount ?? 0) || 0);
    }

    const allKeys = new Set([...preMap.keys(), ...postMap.keys()]);
    const tokenChanges: string[] = [];
    for (const key of [...allKeys].sort()) {
      const preVal = preMap.get(key) ?? 0;
      const postVal = postMap.get(key) ?? 0;
      const diff = postVal - preVal;
      if (Math.abs(diff) > 0) {
        const mint = key.split(":")[1];
        const { symbol } = identifyToken(mint);
        const sign = diff > 0 ? "+" : "";
        // Find owner
        let owner = "";
        for (const tb of [...postToken, ...preToken]) {
          if (`${tb.accountIndex}:${tb.mint}` === key) {
            owner = (tb.owner as string) ?? "";
            break;
          }
        }
        tokenChanges.push(`- ${shortAddr(owner)}: ${sign}${diff.toFixed(4)} ${symbol}`);
      }
    }

    if (tokenChanges.length > 0) {
      lines.push("### Token Activity");
      lines.push("");
      lines.push(...tokenChanges);
      lines.push("");
    }
  }

  // Programs invoked
  const instructions = (message.instructions as Array<Record<string, unknown>>) ?? [];
  const programs = new Set<string>();
  for (const instr of instructions) {
    const pid = (instr.programId as string) ?? "";
    if (pid) programs.add(pid);
  }
  const inner = (meta.innerInstructions as Array<Record<string, unknown>>) ?? [];
  for (const ii of inner) {
    const instrs = (ii.instructions as Array<Record<string, unknown>>) ?? [];
    for (const instr of instrs) {
      const pid = (instr.programId as string) ?? "";
      if (pid) programs.add(pid);
    }
  }

  if (programs.size > 0) {
    lines.push("### Programs Involved");
    lines.push("");
    for (const pid of [...programs].sort()) {
      const label = identifyProgram(pid);
      lines.push(`- **${label}** (\`${pid.slice(0, 16)}...\`)`);
    }
    lines.push("");
  }

  // Log messages
  const logs = (meta.logMessages as string[]) ?? [];
  if (logs.length > 0) {
    lines.push("### On-chain Logs (up to 10)");
    lines.push("");
    lines.push("```");
    for (const log of logs.slice(0, 10)) {
      lines.push(log);
    }
    if (logs.length > 10) {
      lines.push(`... and ${logs.length - 10} more`);
    }
    lines.push("```");
    lines.push("");
  }

  lines.push("---");
  lines.push("_And THAT, folks, is what happened on-chain!_");

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Main analysis function
// ---------------------------------------------------------------------------

export async function narrateTransaction(signature: string): Promise<string> {
  // Try enhanced API first
  const enhanced = await fetchEnhancedTransaction(signature);

  if (enhanced) {
    return narrateEnhanced(enhanced);
  }

  // Fall back to standard RPC
  const raw = await fetchRawTransaction(signature);
  if (!raw) {
    throw new Error("Transaction not found. Double-check that signature.");
  }
  return narrateRaw(raw);
}
