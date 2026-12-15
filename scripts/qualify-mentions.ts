import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCapturedResponse } from "../src/experiment/raw-response.js";
import { parseGetXApiPage } from "../src/adapters/getxapi.js";
import { parseGetAccountInfoBatch } from "../src/adapters/solana-rpc.js";
import { qualifyMintAttribution, type MintIdentity, type MintReference } from "../src/collect/attribution.js";
import { extractMintCandidates } from "../src/collect/reference-extraction.js";
import { isMint } from "../src/measure.js";

/**
 * X3 offline qualification of a stored GetXAPI advanced_search page (posts
 * retrieved by querying a mint address). Consumes verified raw bytes only.
 * Each post's own text is the reference; account identity reads supply the
 * mint check. No network, no secret, no clock read beyond the records.
 *
 * Usage: npm run qualify:mentions -- <searchRawDir> <accountsRawDir[,dir...]|-> [decisionIso]
 */
const [searchDir, accountsDir, decisionIso] = process.argv.slice(2);
if (!searchDir || !accountsDir) {
  throw new Error("Usage: qualify:mentions -- <searchRawDir> <accountsRawDir|-> [decisionIso]");
}
const search = readCapturedResponse(searchDir, "getx");
const identities: MintIdentity[] = [];
let identitiesAtMs: number | null = null;
const accountsDirs = accountsDir === "-" ? [] : accountsDir.split(",").filter(Boolean);
const seenMints = new Set<string>();
for (const dir of accountsDirs) {
  const requests = JSON.parse(readFileSync(join(dir, "requests.json"), "utf8")) as {
    entries: Array<{ mint: string; name: string }>;
  };
  for (const entry of requests.entries) {
    if (seenMints.has(entry.mint)) continue;
    const captured = readCapturedResponse(dir, entry.name);
    const read = parseGetAccountInfoBatch(captured.body, [entry.mint]).get(entry.mint) ?? { kind: "rejected" as const };
    const readAtMs = Date.parse(captured.receipt.receivedAt);
    identities.push({ mint: entry.mint, readAtMs, account: read });
    seenMints.add(entry.mint);
    identitiesAtMs = Math.max(identitiesAtMs ?? 0, readAtMs);
  }
}
const decisionAtMs = decisionIso ? Date.parse(decisionIso) : identitiesAtMs ?? Date.parse(search.receipt.receivedAt);
if (!Number.isFinite(decisionAtMs)) throw new Error("invalid decision time");

const page = parseGetXApiPage(search.body);
const rows = page.tweets.map((tweet) => {
  const candidates = extractMintCandidates(tweet.text);
  const references: MintReference[] = tweet.createdAtMs === null ? [] : candidates.map((mint) => ({
    mint, method: "same_post" as const, availableAtMs: tweet.createdAtMs!,
  }));
  const qualification = qualifyMintAttribution({ decisionAtMs, references, identities });
  return {
    postId: tweet.id,
    createdAt: tweet.createdAt,
    authorHandle: tweet.authorHandle,
    authorFollowers: tweet.authorFollowers,
    candidates,
    unknownCandidates: candidates.filter((c) => !identities.some((i) => i.mint === c)),
    qualification,
  };
});
const reasons: Record<string, number> = {};
let resolved = 0;
for (const row of rows) {
  const q = row.qualification;
  if (q.status === "resolved") resolved += 1;
  else reasons[q.reason] = (reasons[q.reason] ?? 0) + 1;
}
const summary = {
  tweetsReturned: rows.length,
  tweetsWithCandidate: rows.filter((r) => r.candidates.length > 0).length,
  tweetsWithMultipleCandidates: rows.filter((r) => r.candidates.length > 1).length,
  candidatesOutsideIdentityReads: rows.reduce((n, r) => n + r.unknownCandidates.length, 0),
  resolved,
  unresolvedReasons: reasons,
  identityReads: identities.length,
  identitiesThatAreMints: identities.filter((i) => isMint(i.account)).length,
  resolvedDistinctMints: new Set(rows.filter((r) => r.qualification.status === "resolved")
    .map((r) => (r.qualification as { mint: string }).mint)).size,
  hasMore: page.hasMore,
};
const derived = {
  schema: "x3-mentions-v1",
  decisionAt: new Date(decisionAtMs).toISOString(),
  sources: {
    search: { directory: searchDir, sha256: search.receipt.sha256 },
    accounts: accountsDirs.length ? { directories: accountsDirs, reads: identities.length } : null,
  },
  limitations: [
    "search result page is one provider page (~20 max), not the whole conversation space",
    "account identity reads postdate the tweets; readAtMs is the RPC receipt time",
    "posts were retrieved by querying a mint address, so candidate presence is expected by construction",
  ],
  summary,
  rows,
};
process.umask(0o077);
mkdirSync("data", { recursive: true });
writeFileSync(join("data", "x3-mentions-qualification.json"), JSON.stringify(derived, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
for (const r of rows) {
  console.log("-", r.postId, r.createdAt, "@" + (r.authorHandle ?? "?"), "| candidates:", r.candidates.length,
    "| unknown:", r.unknownCandidates.length, "|", r.qualification.status,
    r.qualification.status === "resolved" ? `${r.qualification.mint.slice(0, 6)}…` : (r.qualification.reason ?? ""));
}
