import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readCapturedResponse } from "../src/experiment/raw-response.js";
import { parseGetXApiPage, type GetXApiTweet } from "../src/adapters/getxapi.js";
import { parseGetAccountInfoBatch } from "../src/adapters/solana-rpc.js";
import { qualifyMintAttribution, type MintIdentity, type MintReference } from "../src/collect/attribution.js";
import { extractMintCandidates } from "../src/collect/reference-extraction.js";
import { isMint } from "../src/measure.js";

/**
 * Offline descriptive attention/mention metrics over stored GetXAPI pages.
 *
 * Reuses the exact qualification rules of `qualify:mentions`: candidates come
 * from `extractMintCandidates(post text)`, become `same_post` references at the
 * post time, and are resolved by `qualifyMintAttribution` against stored
 * account identity reads. No network, no secret, no paid call: only verified
 * raw bytes already on disk are consumed.
 *
 * Usage:
 *   node --import tsx scripts/measure-mentions.ts \
 *     <searchRawDir[,dir...]> <accountsRawDir[,dir...]|-> [alertArchivePath|-|env:XSCANNER_ALERT_ARCHIVE] [decisionIso]
 *
 * Output: console table + data/measure-mentions.json (gitignored).
 */

/** One post resolved to exactly one mint by `qualifyMintAttribution`. */
export type ResolvedPost = {
  postId: string;
  mint: string;
  createdAtMs: number | null;
  createdAt: string | null;
  authorId: string | null;
  authorHandle: string | null;
  authorFollowers: number | null;
  likeCount: number;
  sourceDir: string;
};

/** Descriptive per-mint statistics over resolved posts. */
export type MintStats = {
  mint: string;
  posts: number;
  uniqueAuthors: number;
  postsWithCreatedAt: number;
  firstCreatedAt: string | null;
  lastCreatedAt: string | null;
  spanSeconds: number | null;
  totalLikes: number;
  medianLikes: number | null;
  postsWithFollowers: number;
  medianAuthorFollowers: number | null;
  medianInterPostSeconds: number | null;
  alertRowsLinked: number | null;
};

/** One alert-archive row, reduced to the only joinable field. */
export type AlertArchiveRow = { mints?: readonly unknown[] };

/** Median of numeric values; null on empty input. Even counts average the middle pair. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Count alert rows per mint using the exact archive key: every string entry of
 * `rows[].mints[]` (case-sensitive, no trimming or normalization). The current
 * archive carries at most one mint per row, so entry count == row count there.
 */
export function countAlertsByMint(rows: readonly AlertArchiveRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const entries = Array.isArray(row?.mints) ? row.mints : [];
    for (const entry of entries) {
      if (typeof entry !== "string" || entry.length === 0) continue;
      counts.set(entry, (counts.get(entry) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Per-mint descriptive statistics over resolved posts.
 * Duplicate (postId, mint) occurrences collapse to the first occurrence.
 * `alertCounts`, when supplied, attaches exact-string alert-row counts per mint.
 */
export function summarizeResolvedPosts(
  posts: readonly ResolvedPost[],
  alertCounts?: ReadonlyMap<string, number> | null,
): MintStats[] {
  const byMint = new Map<string, ResolvedPost[]>();
  const seen = new Set<string>();
  for (const post of posts) {
    const key = `${post.postId}\0${post.mint}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const group = byMint.get(post.mint) ?? [];
    group.push(post);
    byMint.set(post.mint, group);
  }
  const stats: MintStats[] = [];
  for (const mint of [...byMint.keys()].sort()) {
    const group = byMint.get(mint)!;
    const times = group
      .map((p) => p.createdAtMs)
      .filter((t): t is number => t !== null)
      .sort((a, b) => a - b);
    const gapsSeconds: number[] = [];
    for (let i = 1; i < times.length; i++) gapsSeconds.push((times[i]! - times[i - 1]!) / 1000);
    const followers = group
      .map((p) => p.authorFollowers)
      .filter((f): f is number => f !== null);
    const authors = new Set(group.map((p) => p.authorId ?? p.authorHandle ?? p.postId));
    stats.push({
      mint,
      posts: group.length,
      uniqueAuthors: authors.size,
      postsWithCreatedAt: times.length,
      firstCreatedAt: times.length ? new Date(times[0]!).toISOString() : null,
      lastCreatedAt: times.length ? new Date(times[times.length - 1]!).toISOString() : null,
      spanSeconds: times.length >= 2 ? (times[times.length - 1]! - times[0]!) / 1000 : null,
      totalLikes: group.reduce((sum, p) => sum + p.likeCount, 0),
      medianLikes: median(group.map((p) => p.likeCount)),
      postsWithFollowers: followers.length,
      medianAuthorFollowers: median(followers),
      medianInterPostSeconds: median(gapsSeconds),
      alertRowsLinked: alertCounts ? (alertCounts.get(mint) ?? 0) : null,
    });
  }
  return stats;
}

function loadIdentities(accountsDirs: readonly string[]): { identities: MintIdentity[]; identitiesAtMs: number | null } {
  const identities: MintIdentity[] = [];
  const seenMints = new Set<string>();
  let identitiesAtMs: number | null = null;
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
  return { identities, identitiesAtMs };
}

function loadAlertArchive(pathArg: string): {
  counts: Map<string, number>;
  rows: number;
  distinctMints: number;
  sha256: string;
  fileName: string;
} {
  const bytes = readFileSync(pathArg);
  const parsed = JSON.parse(bytes.toString("utf8")) as unknown;
  const rows: AlertArchiveRow[] = Array.isArray(parsed)
    ? (parsed as AlertArchiveRow[])
    : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { rows?: unknown }).rows)
      ? ((parsed as { rows: AlertArchiveRow[] }).rows)
      : (() => { throw new Error("alert archive: no rows[] array found"); })();
  const counts = countAlertsByMint(rows);
  return {
    counts,
    rows: rows.length,
    distinctMints: counts.size,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    fileName: basename(pathArg),
  };
}

function toResolvedPost(tweet: GetXApiTweet, mint: string, sourceDir: string): ResolvedPost {
  return {
    postId: tweet.id,
    mint,
    createdAtMs: tweet.createdAtMs,
    createdAt: tweet.createdAt,
    authorId: tweet.authorId,
    authorHandle: tweet.authorHandle,
    authorFollowers: tweet.authorFollowers,
    likeCount: tweet.likeCount,
    sourceDir,
  };
}

function main(): void {
  const [searchArg, accountsArg, alertsArg, decisionIso] = process.argv.slice(2);
  if (!searchArg || !accountsArg) {
    throw new Error(
      "Usage: measure-mentions -- <searchRawDir[,dir...]> <accountsRawDir[,dir...]|-> [alertArchivePath|-|env:XSCANNER_ALERT_ARCHIVE] [decisionIso]",
    );
  }
  const searchDirs = searchArg.split(",").filter(Boolean);
  const accountsDirs = accountsArg === "-" ? [] : accountsArg.split(",").filter(Boolean);

  const alertsPath = !alertsArg
    ? (process.env.XSCANNER_ALERT_ARCHIVE ?? null)
    : alertsArg === "-"
      ? null
      : alertsArg.startsWith("env:")
        ? (() => {
            const name = alertsArg.slice(4);
            const value = process.env[name];
            if (!value) throw new Error(`alert archive: environment variable ${name} is not set`);
            return value;
          })()
        : alertsArg;
  const alertArchive = alertsPath ? loadAlertArchive(alertsPath) : null;

  const { identities, identitiesAtMs } = loadIdentities(accountsDirs);

  const resolved: ResolvedPost[] = [];
  const pendingQualifications: Array<{ tweet: GetXApiTweet; references: MintReference[]; sourceDir: string }> = [];
  const unresolvedReasons: Record<string, number> = {};
  let tweetsReturned = 0;
  let searchReceivedAtMs: number | null = null;
  const seenPostMint = new Set<string>();
  let resolvedWithRetroactiveIdentity = 0;
  let duplicateOccurrencesRemoved = 0;

  for (const dir of searchDirs) {
    const search = readCapturedResponse(dir, "getx");
    searchReceivedAtMs = Math.max(searchReceivedAtMs ?? 0, Date.parse(search.receipt.receivedAt));
    const page = parseGetXApiPage(search.body);
    tweetsReturned += page.tweets.length;
    for (const tweet of page.tweets) {
      const candidates = extractMintCandidates(tweet.text);
      const references: MintReference[] =
        tweet.createdAtMs === null
          ? []
          : candidates.map((mint) => ({ mint, method: "same_post" as const, availableAtMs: tweet.createdAtMs! }));
      pendingQualifications.push({ tweet, references, sourceDir: dir });
    }
  }

  const knownTimes = [identitiesAtMs, searchReceivedAtMs].filter((t): t is number => t !== null);
  const decisionAtMs = decisionIso ? Date.parse(decisionIso) : knownTimes.length ? Math.max(...knownTimes) : NaN;
  if (!Number.isFinite(decisionAtMs)) throw new Error("invalid decision time");

  for (const { tweet, references, sourceDir } of pendingQualifications) {
    const qualification = qualifyMintAttribution({ decisionAtMs, references, identities });
    if (qualification.status !== "resolved") {
      unresolvedReasons[qualification.reason] = (unresolvedReasons[qualification.reason] ?? 0) + 1;
      continue;
    }
    const key = `${tweet.id}\0${qualification.mint}`;
    if (seenPostMint.has(key)) {
      duplicateOccurrencesRemoved += 1;
      continue;
    }
    seenPostMint.add(key);
    if (!qualification.identityKnownBeforeReference) resolvedWithRetroactiveIdentity += 1;
    resolved.push(toResolvedPost(tweet, qualification.mint, sourceDir));
  }

  const mints = summarizeResolvedPosts(resolved, alertArchive?.counts ?? null);
  const resolvedMintSet = new Set(mints.map((m) => m.mint));
  const linkedAlertRows = alertArchive
    ? [...resolvedMintSet].reduce((sum, mint) => sum + (alertArchive.counts.get(mint) ?? 0), 0)
    : null;

  const summary = {
    searchPages: searchDirs.length,
    tweetsReturned,
    resolvedPosts: resolved.length,
    unresolvedReasons,
    duplicatePostMintOccurrencesRemoved: duplicateOccurrencesRemoved,
    identityReads: identities.length,
    identitiesThatAreMints: identities.filter((i) => isMint(i.account)).length,
    resolvedDistinctMints: resolvedMintSet.size,
    resolvedWithRetroactiveIdentity,
    alertArchiveRows: alertArchive?.rows ?? null,
    alertArchiveDistinctMints: alertArchive?.distinctMints ?? null,
    resolvedMintsWithAlertMatch: alertArchive
      ? mints.filter((m) => (m.alertRowsLinked ?? 0) > 0).length
      : null,
    resolvedMintsWithoutAlertMatch: alertArchive
      ? mints.filter((m) => (m.alertRowsLinked ?? 0) === 0).length
      : null,
    alertRowsLinkedToResolvedMints: linkedAlertRows,
  };

  const derived = {
    schema: "measure-mentions-v1",
    decisionAt: new Date(decisionAtMs).toISOString(),
    decisionSource: decisionIso ? "explicit" : "latest_record",
    sources: {
      searchDirectories: searchDirs,
      accountsDirectories: accountsDirs.length ? accountsDirs : null,
      alertArchive: alertArchive
        ? {
            fileName: alertArchive.fileName,
            sha256: alertArchive.sha256,
            rows: alertArchive.rows,
            distinctMints: alertArchive.distinctMints,
            joinKey:
              "exact case-sensitive string match: resolved mint == an entry of archive rows[].mints[]; " +
              "no ticker/name field exists in this archive and no normalization is applied",
          }
        : null,
    },
    summary,
    mints,
    limitations: [
      "one stored provider page per query (~20 posts max), not the whole conversation space",
      "queries were built per ticker/mint, so candidate presence is expected by construction; not a representative sample",
      "identity reads may postdate the reference; resolvedWithRetroactiveIdentity counts resolved posts whose identity read happened after the post; default decision time is the newest record among search and identity receipts (or explicit DECISION_ISO)",
      "alert join is exact-string on mint only; tickers/names are not present in the alert archive, so homonyms cannot be joined or excluded",
      "like/follower counts are those stored in the captured pages, frozen at capture time",
    ],
  };

  process.umask(0o077);
  mkdirSync("data", { recursive: true });
  writeFileSync(join("data", "measure-mentions.json"), JSON.stringify(derived, null, 2) + "\n");

  console.log(JSON.stringify(summary, null, 2));
  const header = ["Mint", "Posts", "Authors", "First", "Last", "LikesTot", "LikesMed", "FollMed", "GapMed(s)", "Alerts"];
  console.log(header.join("\t"));
  for (const m of mints) {
    console.log(
      [
        m.mint,
        String(m.posts),
        String(m.uniqueAuthors),
        m.firstCreatedAt?.slice(0, 19) ?? "-",
        m.lastCreatedAt?.slice(0, 19) ?? "-",
        String(m.totalLikes),
        m.medianLikes === null ? "-" : String(m.medianLikes),
        m.medianAuthorFollowers === null ? "-" : String(m.medianAuthorFollowers),
        m.medianInterPostSeconds === null ? "-" : String(m.medianInterPostSeconds),
        m.alertRowsLinked === null ? "-" : String(m.alertRowsLinked),
      ].join("\t"),
    );
  }
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) main();
