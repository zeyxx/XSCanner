import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCapturedResponse } from "../src/experiment/raw-response.js";
import { parseGetXApiBatchDetail } from "../src/adapters/getxapi.js";
import { parseGetAccountInfoBatch } from "../src/adapters/solana-rpc.js";
import { qualifyMintAttribution, type MintIdentity, type MintReference } from "../src/collect/attribution.js";
import { containsName, containsTicker, extractMintCandidates } from "../src/collect/reference-extraction.js";
import { isMint } from "../src/measure.js";

/**
 * X3-B offline qualification on real stored acquisitions.
 * Consumes verified raw bytes only: DexScreener profiles (declared social
 * links), GetXAPI batch detail (post text), DexScreener token metadata
 * (ticker/name) and optional Solana account raw reads (mint identity).
 * No network, no secret, no clock read beyond the records.
 *
 * Usage: npm run qualify:x3b -- <profilesRawDir> <postsRawDir> <tokensRawDir> <accountsRawDir|-> [decisionIso]
 */
const [profilesDir, postsDir, tokensDir, accountsDir, decisionIso] = process.argv.slice(2);
if (!profilesDir || !postsDir || !tokensDir || !accountsDir) {
  throw new Error("Usage: qualify:x3b -- <profilesRawDir> <postsRawDir> <tokensRawDir> <accountsRawDir|-> [decisionIso]");
}
const profiles = readCapturedResponse(profilesDir, "profiles");
const postsRaw = readCapturedResponse(postsDir, "posts");
const tokensRaw = readCapturedResponse(tokensDir, "tokens");
const identities: MintIdentity[] = [];
let accountsDecisionAtMs: number | null = null;
if (accountsDir !== "-") {
  const requests = JSON.parse(readFileSync(join(accountsDir, "requests.json"), "utf8")) as {
    entries: Array<{ mint: string; name: string }>;
  };
  for (const entry of requests.entries) {
    const captured = readCapturedResponse(accountsDir, entry.name);
    const read = parseGetAccountInfoBatch(captured.body, [entry.mint]).get(entry.mint) ?? { kind: "rejected" as const };
    const readAtMs = Date.parse(captured.receipt.receivedAt);
    identities.push({ mint: entry.mint, readAtMs, account: read });
    accountsDecisionAtMs = Math.max(accountsDecisionAtMs ?? 0, readAtMs);
  }
}
// Default decision = newest known record (same rule as qualify:mentions), so
// later posts or reads are not silently excluded as future evidence.
const knownTimes = [
  accountsDecisionAtMs,
  Date.parse(profiles.receipt.receivedAt),
  Date.parse(postsRaw.receipt.receivedAt),
  Date.parse(tokensRaw.receipt.receivedAt),
].filter((t): t is number => Number.isFinite(t));
const decisionAtMs = decisionIso ? Date.parse(decisionIso) : knownTimes.length ? Math.max(...knownTimes) : NaN;
if (!Number.isFinite(decisionAtMs)) throw new Error("invalid decision time");

const profileRows = (Array.isArray(profiles.body) ? profiles.body : []) as Array<Record<string, unknown>>;
const batch = parseGetXApiBatchDetail(postsRaw.body);
const postsById = new Map(batch.posts.map((p) => [p.id, p]));
const tokenRows = (Array.isArray((tokensRaw.body as Record<string, unknown>).pairs)
  ? ((tokensRaw.body as Record<string, unknown>).pairs as Array<Record<string, unknown>>) : []);
const metaByMint = new Map<string, { symbol: string | null; name: string | null }>();
for (const row of tokenRows) {
  const base = (row.baseToken ?? {}) as Record<string, unknown>;
  const mint = typeof base.address === "string" ? base.address : null;
  if (!mint || metaByMint.has(mint)) continue;
  metaByMint.set(mint, {
    symbol: typeof base.symbol === "string" ? base.symbol : null,
    name: typeof base.name === "string" ? base.name : null,
  });
}

const statusLink = /^https?:\/\/(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/;
const pairs: Array<Record<string, unknown>> = [];
for (const row of profileRows) {
  if (row.chainId !== "solana" || typeof row.tokenAddress !== "string") continue;
  const mint = row.tokenAddress;
  const links = Array.isArray(row.links) ? (row.links as Array<Record<string, unknown>>) : [];
  const postIds = new Set<string>();
  for (const link of links) {
    if (typeof link.url !== "string") continue;
    const m = statusLink.exec(link.url);
    if (m) postIds.add(m[1]!);
  }
  if (!postIds.size) continue;
  const meta = metaByMint.get(mint) ?? { symbol: null, name: null };
  for (const postId of postIds) {
    const post = postsById.get(postId);
    if (!post) {
      pairs.push({ postId, mint, symbol: meta.symbol, name: meta.name, postAvailable: false });
      continue;
    }
    const texts: Array<{ text: string; method: MintReference["method"] }> = [{ text: post.text, method: "same_post" }];
    const quotedText = post.quotedId ? findQuotedText(postsRaw.body, postId) : null;
    if (quotedText) texts.push({ text: quotedText, method: "same_thread" });
    const references: MintReference[] = [];
    for (const t of texts) {
      for (const candidate of extractMintCandidates(t.text)) {
        references.push({ mint: candidate, method: t.method, availableAtMs: post.createdAtMs ?? 0 });
      }
    }
    const allText = texts.map((t) => t.text).join("\n");
    const qualification = qualifyMintAttribution({ decisionAtMs, references, identities });
    pairs.push({
      postId,
      mint,
      symbol: meta.symbol,
      name: meta.name,
      postAvailable: true,
      postCreatedAt: post.createdAt,
      author: post.authorHandle,
      postDeclaredAtMs: decisionAtMs,
      postObservedOrder: post.createdAtMs !== null && post.createdAtMs <= decisionAtMs ? "before_decision" : "after_decision",
      mintCandidates: extractMintCandidates(allText),
      tickerEvidence: meta.symbol ? containsTicker(allText, meta.symbol) : false,
      nameEvidence: meta.name ? containsName(allText, meta.name) : false,
      qualification,
    });
  }
}

/** Quoted tweet text lives inside the raw batch response, not the parsed projection. */
function findQuotedText(raw: unknown, postId: string): string | null {
  const data = (raw as { data?: { tweets?: unknown[] } })?.data;
  const list = Array.isArray(data?.tweets) ? data!.tweets! : [];
  for (const item of list) {
    const t = item as { id?: unknown; quoted_tweet?: { text?: unknown } | null };
    if (t.id === postId && typeof t.quoted_tweet?.text === "string") return t.quoted_tweet.text;
  }
  return null;
}

const available = pairs.filter((p) => p.postAvailable);
const summary = {
  declaredPairs: pairs.length,
  postsAvailable: available.length,
  postsMissing: pairs.length - available.length,
  withExplicitMintCandidate: available.filter((p) => (p.mintCandidates as string[]).length > 0).length,
  withTickerEvidence: available.filter((p) => p.tickerEvidence && !(p.mintCandidates as string[]).length).length,
  withNameEvidence: available.filter((p) => p.nameEvidence && !(p.mintCandidates as string[]).length).length,
  withTickerOrNameEvidence: available.filter((p) => (p.tickerEvidence || p.nameEvidence) && !(p.mintCandidates as string[]).length).length,
  noTextEvidence: available.filter((p) => !p.tickerEvidence && !p.nameEvidence).length,
  resolved: pairs.filter((p) => (p.qualification as { status?: string } | undefined)?.status === "resolved").length,
  identityReads: identities.length,
  identitiesThatAreMints: identities.filter((i) => isMint(i.account)).length,
};
const derived = {
  schema: "x3b-qualification-v1",
  decisionAt: new Date(decisionAtMs).toISOString(),
  decisionSource: decisionIso ? "explicit" : "latest_record",
  sources: {
    profiles: { directory: profilesDir, sha256: profiles.receipt.sha256 },
    posts: { directory: postsDir, sha256: postsRaw.receipt.sha256 },
    tokens: { directory: tokensDir, sha256: tokensRaw.receipt.sha256 },
    accounts: accountsDir === "-" ? null : { directory: accountsDir, reads: identities.length },
  },
  limitations: [
    "social link declared by token metadata is not evidence that the post mentions the token",
    accountsDir === "-"
      ? "no on-chain mint identity read supplied; a candidate mint ends unresolved/identity_unavailable"
      : "account identity reads postdate the profiles snapshot and the post creation; readAt is the RPC receipt time, not the original alert time",
    "one recent profiles page, not a representative sample of the market",
  ],
  summary,
  pairs,
};
process.umask(0o077);
mkdirSync("data", { recursive: true });
writeFileSync(join("data", "x3b-qualification.json"), JSON.stringify(derived, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
for (const p of pairs) {
  console.log(
    "-", p.postId, String(p.mint).slice(0, 6) + "…", `$${p.symbol ?? "?"}`,
    "| post:", p.postAvailable ? "yes" : "MISSING",
    "| mint:", (p.mintCandidates as string[] | undefined)?.length ?? 0,
    "| ticker:", p.tickerEvidence ?? false,
    "| name:", p.nameEvidence ?? false,
    "|", (p.qualification as { status: string; reason?: string })?.status,
    (p.qualification as { reason?: string })?.reason ?? "",
  );
}
