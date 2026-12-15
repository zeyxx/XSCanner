import { appendFileSync, mkdirSync } from "node:fs";
import { createRawRun, captureRawResponse, readCapturedJson } from "../src/experiment/raw-response.js";

/**
 * Single-request acquisition of public DexScreener token metadata
 * (symbol/name), used to test ticker-only and name-only evidence in X3.
 * No key, no billing. Raw response bytes preserved before any projection.
 *
 * Usage: npm run probe:dexsymbols -- --raw-retention-confirmed <mint,mint,...>
 */
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== "--raw-retention-confirmed" || !args[1] || args[1].startsWith("--")) {
  throw new Error("Usage: npm run probe:dexsymbols -- --raw-retention-confirmed <mint,mint,...>");
}
const mints = [...new Set(args[1].split(",").map((s) => s.trim()).filter(Boolean))];
if (!mints.length || mints.length > 30) throw new Error("invalid mint count");
const url = `https://api.dexscreener.com/latest/dex/tokens/${mints.join(",")}`;
const evidenceDir = createRawRun("dexscreener-tokens");
console.log("Private raw evidence:", evidenceDir);
const receipt = await captureRawResponse(evidenceDir, "tokens", url, {});
const raw = readCapturedJson(evidenceDir, "tokens") as { pairs?: Array<Record<string, unknown>> };
const pairs = Array.isArray(raw.pairs) ? raw.pairs : [];
const seen = new Map<string, { mint: string; symbol: string | null; name: string | null }>();
for (const p of pairs) {
  const base = (p.baseToken ?? {}) as Record<string, unknown>;
  const mint = typeof base.address === "string" ? base.address : null;
  if (!mint || seen.has(mint)) continue;
  seen.set(mint, {
    mint,
    symbol: typeof base.symbol === "string" ? base.symbol : null,
    name: typeof base.name === "string" ? base.name : null,
  });
}
process.umask(0o077);
mkdirSync("data", { recursive: true });
appendFileSync(
  "data/dex-token-metadata.jsonl",
  JSON.stringify({
    fetchedAt: new Date().toISOString(),
    rawEvidence: { directory: evidenceDir, name: "tokens" },
    requested: mints,
    status: receipt.status,
    sha256: receipt.sha256,
    tokens: [...seen.values()],
  }) + "\n",
);
console.log("status:", receipt.status, "sha256:", receipt.sha256);
console.log("mints requested:", mints.length, "resolved:", seen.size);
for (const t of seen.values()) console.log("-", t.mint, "|", t.symbol, "|", t.name);
