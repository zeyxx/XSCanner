import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRawRun, captureRawRequest, readCapturedJson, assertCredentialFreeRpcUrl } from "../src/experiment/raw-response.js";
import { buildGetAccountInfoBatch, parseGetAccountInfoBatch } from "../src/adapters/solana-rpc.js";

/**
 * Read-only Solana `getAccountInfo` reads for supplied mints, one request per
 * mint, sequential and bounded. The public RPC rejects JSON-RPC batch arrays
 * with HTTP 429, so this uses single requests and stops at the first failure
 * without retrying. No key, no billing. Raw response bytes preserved before
 * deriving identity facts; each mint carries its own read timestamp.
 *
 * Usage: npm run probe:accounts -- --raw-retention-confirmed <mint,mint,...> [rpcUrl] [gapMs]
 */
const args = process.argv.slice(2);
if (args.length < 2 || args.length > 4 || args[0] !== "--raw-retention-confirmed" || !args[1]) {
  throw new Error("Usage: probe:accounts -- --raw-retention-confirmed <mint,mint,...> [rpcUrl] [gapMs]");
}
const mints = [...new Set(args[1].split(",").map((s) => s.trim()).filter(Boolean))];
const rpcUrl = assertCredentialFreeRpcUrl(args[2] ?? "https://api.mainnet-beta.solana.com");
const gapMs = args[3] ? Number(args[3]) : 1200;
if (!Number.isFinite(gapMs) || gapMs < 0) throw new Error("invalid gap");
const evidenceDir = createRawRun("solana-accounts");
console.log("Private raw evidence:", evidenceDir);
process.umask(0o077);
mkdirSync("data", { recursive: true });
const rows: Array<Record<string, unknown>> = [];
let stoppedAt: string | null = null;
for (let i = 0; i < mints.length; i++) {
  const mint = mints[i]!;
  const name = `acct-${String(i).padStart(2, "0")}`;
  if (i > 0) await new Promise((r) => setTimeout(r, gapMs));
  let receipt;
  try {
    receipt = await captureRawRequest(
      evidenceDir, name, rpcUrl, { "content-type": "application/json" },
      { method: "POST", body: buildGetAccountInfoBatch([mint]) },
    );
  } catch (e) {
    stoppedAt = mint;
    console.error("stopped at", mint, ":", e instanceof Error ? e.message : "unknown error");
    break;
  }
  const reads = parseGetAccountInfoBatch(readCapturedJson(evidenceDir, name), [mint]);
  const read = reads.get(mint) ?? { kind: "rejected" as const };
  const row = read.kind === "account"
    ? {
        mint, kind: read.kind, owner: read.owner, executable: read.executable,
        dataLength: read.data.length,
        dataSha256: createHash("sha256").update(read.data).digest("hex"),
      }
    : { mint, kind: read.kind };
  rows.push({ ...row, readAt: receipt.receivedAt, rawEvidence: { directory: evidenceDir, name } });
}
// Request map kept beside the raw bodies so offline replay never needs derived files.
writeFileSync(join(evidenceDir, "requests.json"), JSON.stringify({ rpcUrl, entries: rows.map((r) => ({ mint: r.mint, name: String((r.rawEvidence as {name: string}).name) })) }) + "\n", { mode: 0o600 });

appendFileSync(
  "data/mint-identities.jsonl",
  JSON.stringify({
    finishedAt: new Date().toISOString(),
    rawEvidence: { directory: evidenceDir },
    rpcUrl,
    requested: mints.length,
    observed: rows.length,
    stoppedAt,
    rows,
  }) + "\n",
);
console.log("observed:", rows.length, "/", mints.length, stoppedAt ? `(stopped at ${stoppedAt})` : "");
for (const r of rows) {
  console.log("-", r.mint, "|", r.kind,
    r.kind === "account" ? `| owner=${String(r.owner).slice(0, 8)}… | ${r.dataLength} bytes | sha=${String(r.dataSha256).slice(0, 12)}…` : "");
}
