import { isMint, type AccountRead } from "../measure.js";
import {
  assessPointInTimeCounts,
  parseXCountsPageStrict,
  type CountsAcquisitionEvidence,
  type XCountBin,
} from "../adapters/x-counts.js";

/**
 * First standalone observation contract: exact mint-address query only.
 * Callers supply actual account evidence and original counts response with
 * acquisition timestamps; this module neither fetches nor invents them.
 * Keep the original input separately if it is lawful to retain it for replay.
 */
export type AttentionInput = {
  mint: string;
  identity: { mint: string; readAtMs: number; account: AccountRead } | null;
  counts: {
    query: string;
    rawResponse: unknown;
    acquisition: Omit<CountsAcquisitionEvidence, "decisionAtMs">;
    availableAtMs: number | null;
  } | null;
};

type ObservationBase = {
  schemaVersion: "attention-counts-v1";
  source: "x-api-v2-recent-counts";
  attribution: "exact-mint-address-query";
  mint: string;
};
export type AttentionObservation = ObservationBase & (
  | {
      status: "unavailable";
      reason: string;
      totalMentions: null;
      bins: null;
      availableAtMs: null;
    }
  | {
      status: "observed";
      identityReadAtMs: number;
      requestStartedAtMs: number;
      responseReceivedAtMs: number;
      availableAtMs: number;
      windowStartMs: number;
      windowEndMs: number;
      totalMentions: number;
      bins: XCountBin[];
    }
);

/**
 * A deterministic, bounded-window observation of raw mention volume.
 * This is not a score, independent voices, market signal, or certification
 * of the caller's provenance. No as-of decision is implied by "observed".
 */
export function qualifyAttentionObservation(input: AttentionInput): AttentionObservation {
  const base: ObservationBase = {
    schemaVersion: "attention-counts-v1",
    source: "x-api-v2-recent-counts",
    attribution: "exact-mint-address-query",
    mint: input.mint,
  };
  const unknown = (reason: string): AttentionObservation => ({
    ...base, status: "unavailable", reason,
    totalMentions: null, bins: null, availableAtMs: null,
  });
  const identity = input.identity;
  if (!input.mint || !identity || identity.mint !== input.mint ||
      !Number.isSafeInteger(identity.readAtMs) || identity.account.kind !== "account") {
    return unknown("identity_unavailable");
  }
  if (!isMint(identity.account)) return unknown("not_a_mint");
  const counts = input.counts;
  if (!counts) return unknown("counts_unavailable");
  if (counts.query !== input.mint) return unknown("query_mismatch");
  const { requestStartedAtMs: requested, responseReceivedAtMs: received,
    queryWindowStartMs: start, queryWindowEndMs: end } = counts.acquisition;
  const available = counts.availableAtMs;
  if (requested === null || received === null || start === null || end === null || available === null ||
      ![requested, received, start, end, available].every(Number.isSafeInteger) ||
      identity.readAtMs > requested || requested > received || received > available ||
      start >= end || end > requested) return unknown("invalid_acquisition");
  // Pilot supports only the recent-counts endpoint's seven-day horizon.
  if (requested - start > 7 * 24 * 60 * 60 * 1000) return unknown("window_out_of_scope");
  const page = parseXCountsPageStrict(counts.rawResponse);
  if (!page) return unknown("invalid_counts");
  const proof = assessPointInTimeCounts(page, { ...counts.acquisition, decisionAtMs: available });
  if (proof.status !== "admissible") return unknown(proof.reason);
  return {
    ...base, status: "observed", identityReadAtMs: identity.readAtMs,
    requestStartedAtMs: requested, responseReceivedAtMs: received,
    availableAtMs: available, windowStartMs: start, windowEndMs: end,
    totalMentions: proof.totalMentions,
    bins: [...page.bins].sort((a, b) => a.startMs - b.startMs),
  };
}
