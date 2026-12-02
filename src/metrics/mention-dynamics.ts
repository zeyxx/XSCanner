import { createHash } from "node:crypto";
import { qualifyAttentionObservation, type AttentionInput } from "../collect/attention.js";

// Exploratory raw-count baseline, not effective voices or a calibrated score.
export const DYNAMICS_VERSION = "mention-dynamics-v1";
const CONFIG = Object.freeze({
  halfLivesMin: Object.freeze([5, 15, 60] as const),
  fastTauMin: 5,
  slowTauMin: 60,
  baselineMinutes: 60,
  windowsMin: Object.freeze([5, 15, 60, 360, 1440] as const),
  poissonCountLimit: 10000,
} as const);
const configHash = createHash("sha256").update(JSON.stringify(CONFIG)).digest("hex");

type Tail = { probability: number | null; reason: string | null };

/** Poisson upper tail for a bounded pilot. Summation in the appropriate tail avoids
 * subtracting a tiny upper tail from one. Return null for a degenerate estimated
 * baseline or outside the explicitly bounded numerical domain. */
export function poissonSurprise(count: number, mean: number): Tail {
  const unknown = (reason: string): Tail => ({ probability: null, reason });
  if (!Number.isSafeInteger(count) || count < 0 || !Number.isFinite(mean) || mean < 0)
    return unknown("invalid_poisson_input");
  if (mean === 0) return unknown("zero_empirical_baseline");
  if (count > CONFIG.poissonCountLimit || mean > CONFIG.poissonCountLimit)
    return unknown("poisson_domain_exceeded");
  if (count === 0) return { probability: 1, reason: null };
  // Tail starting at k (upper) or k-1 (lower).
  const upper = count > mean;
  const k = upper ? count : count - 1;
  let logP = -mean + k * Math.log(mean);
  for (let i = 2; i <= k; i++) logP -= Math.log(i);
  let term = 1, sum = 1;
  if (upper) {
    for (let i = k + 1; i <= k + 100000; i++) {
      term *= mean / i;
      sum += term;
      if (term <= sum * Number.EPSILON) break;
      if (i === k + 100000) return unknown("poisson_nonconvergence");
    }
  } else {
    for (let i = k; i > 0; i--) {
      term *= i / mean;
      sum += term;
      if (term <= sum * Number.EPSILON) break;
    }
  }
  const logMass = logP + Math.log(sum);
  const probability = upper ? Math.exp(logMass) : -Math.expm1(Math.min(0, logMass));
  // A positive exact upper-tail probability may underflow: don't report a false exact zero.
  if (!Number.isFinite(probability) || probability <= 0 || probability > 1)
    return unknown("poisson_numeric_limit");
  return { probability, reason: null };
}

export function deriveMentionDynamics(input: AttentionInput, asOfMs: number) {
  const base = { version: DYNAMICS_VERSION, config: CONFIG, configHash, mint: input.mint };
  const unknown = (reason: string) => ({ ...base, status: "unavailable" as const, reason });
  const observation = qualifyAttentionObservation(input);
  if (observation.status !== "observed") return unknown(observation.reason);
  if (!Number.isSafeInteger(asOfMs) || observation.availableAtMs > asOfMs)
    return unknown("observation_not_available_at_cutoff");
  const values = observation.bins.map(b => b.tweetCount);
  // All bins are closed, contiguous and ordered by X4.1.
  const n = values.length;
  const current = values[n - 1]!;
  const windows = CONFIG.windowsMin.map(minutes => ({
    minutes,
    mentions: n >= minutes ? values.slice(-minutes).reduce((a,b) => a+b, 0) : null,
  }));
  const decayed = CONFIG.halfLivesMin.map(halfLifeMin => {
    const factor = Math.exp(-Math.LN2 / halfLifeMin);
    const mentions = values.reduce((s,c) => s * factor + c, 0);
    return { halfLifeMin, mentions };
  });
  const fastAlpha = -Math.expm1(-1 / CONFIG.fastTauMin);
  const slowAlpha = -Math.expm1(-1 / CONFIG.slowTauMin);
  // Initialize with the first observed bin; do not pad missing history with zero.
  let fast = values[0]!, slow = values[0]!;
  let previousVelocity: number | null = null;
  let velocity: number | null = null;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      fast += fastAlpha * (values[i]! - fast);
      slow += slowAlpha * (values[i]! - slow);
    }
    previousVelocity = velocity;
    velocity = i + 1 >= CONFIG.baselineMinutes && slow > 0 ? fast / slow : null;
  }
  const baseline = n > CONFIG.baselineMinutes
    ? values.slice(-(CONFIG.baselineMinutes+1), -1).reduce((a,b) => a+b, 0) / CONFIG.baselineMinutes
    : null;
  const surprise = baseline === null
    ? { probability: null, reason: "insufficient_prior_minutes" }
    : poissonSurprise(current, baseline);
  return {
    ...base, status: "computed" as const, source: observation.source,
    attribution: observation.attribution, inputAvailableAtMs: observation.availableAtMs,
    windowStartMs: observation.windowStartMs, windowEndMs: observation.windowEndMs,
    evaluatedAsOfMs: asOfMs, observedMinutes: n, totalMentions: observation.totalMentions,
    latestMinuteMentions: current, windows, decayed,
    ewma: {
      fastMentionsPerMin: n >= CONFIG.baselineMinutes ? fast : null,
      slowMentionsPerMin: n >= CONFIG.baselineMinutes ? slow : null,
      velocity, acceleration: velocity !== null && previousVelocity !== null
        ? velocity - previousVelocity : null,
    },
    surprise: { baselineMeanPerMin: baseline, ...surprise },
  };
}
