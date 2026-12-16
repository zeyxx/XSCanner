import { isMint, type AccountRead } from "../measure.js";

/**
 * Local candidate, not an X post parser or a provider integration.
 * The caller supplies reference-to-post/thread binding and original account
 * evidence. This gate cannot authenticate either. A label or ticker is never
 * enough; the brief's dominance heuristic is deferred pending real evidence.
 */
export type MintReference = {
  mint: string;
  method: "same_post" | "same_thread";
  availableAtMs: number;
};

export type MintIdentity = {
  mint: string;
  readAtMs: number;
  account: AccountRead;
};

export type AttributionResult =
  | { status: "resolved"; mint: string; method: MintReference["method"]; availableAtMs: number;
      identityReadAtMs: number; identityKnownBeforeReference: boolean }
  | { status: "unresolved"; reason: "invalid_time" | "no_explicit_reference" |
      "conflicting_references" | "identity_unavailable" | "not_a_mint" | "invalid_address" };

const time = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Validate a canonical 32-byte base58 public-key representation. */
export function isCanonicalPublicKey(s: string): boolean {
  return publicKey(s);
}

function publicKey(s: string): boolean {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  let value = 0n;
  for (const c of s) value = value * 58n + BigInt(alphabet.indexOf(c));
  let bytes = 0;
  while (value > 0n) { bytes++; value >>= 8n; }
  return bytes + (s.match(/^1*/)?.[0].length ?? 0) === 32;
}

export function qualifyMintAttribution(input: {
  decisionAtMs: number;
  references: readonly MintReference[];
  identities: readonly MintIdentity[];
}): AttributionResult {
  const unresolved = (reason: Extract<AttributionResult, {status:"unresolved"}>["reason"]): AttributionResult =>
    ({ status: "unresolved", reason });
  if (!time(input.decisionAtMs) || input.references.some(r => !time(r.availableAtMs)) ||
      input.identities.some(r => !time(r.readAtMs))) return unresolved("invalid_time");
  const refs = input.references.filter(r => r.availableAtMs <= input.decisionAtMs);
  if (!refs.length) return unresolved("no_explicit_reference");
  // Latest identity read per referenced address, as of the cutoff. A read that
  // proves the address is a non-mint account (wallet, program, system account)
  // removes that address from the candidate set; unknown or contradictory
  // reads leave the address in place so ambiguity still fails closed.
  const latestReadAt = (mint: string): number | null => {
    const reads = input.identities.filter(r => r.mint === mint && r.readAtMs <= input.decisionAtMs);
    return reads.length ? Math.max(...reads.map(r => r.readAtMs)) : null;
  };
  const verdict = (mint: string): "mint" | "not_mint" | "unknown" => {
    const reads = input.identities.filter(r => r.mint === mint && r.readAtMs <= input.decisionAtMs);
    if (!reads.length) return "unknown";
    const latest = Math.max(...reads.map(r => r.readAtMs));
    const accounts = reads.filter(r => r.readAtMs === latest).map(r => r.account);
    if (accounts.some(a => a.kind !== "account")) return "unknown";
    const mints = accounts.filter(a => isMint(a)).length;
    if (mints === accounts.length) return "mint";
    if (mints === 0) return "not_mint";
    // Equally recent reads that disagree (mint and non-mint) are contradictory: unknown.
    return "unknown";
  };
  const declared = [...new Set(refs.map(r => r.mint))];
  const candidates = declared.filter(m => verdict(m) !== "not_mint");
  if (!candidates.length) return unresolved("not_a_mint");
  if (candidates.length !== 1) return unresolved("conflicting_references");
  const mint = candidates[0]!;
  if (!publicKey(mint)) return unresolved("invalid_address");
  const reads = input.identities.filter(r => r.mint === mint && r.readAtMs <= input.decisionAtMs);
  if (!reads.length) return unresolved("identity_unavailable");
  // Use only the latest read as of the cutoff. Conflicting equally recent
  // reads fail closed rather than depending on input order; mixed mint and
  // non-mint accounts at the same instant are contradictory, not a verdict.
  const latest = Math.max(...reads.map(r => r.readAtMs));
  const accounts = reads.filter(r => r.readAtMs === latest).map(r => r.account);
  if (accounts.some(a => a.kind !== "account")) return unresolved("identity_unavailable");
  const mintReads = accounts.filter(a => isMint(a)).length;
  if (mintReads === 0) return unresolved("not_a_mint");
  if (mintReads !== accounts.length) return unresolved("identity_unavailable");
  // Reference provenance comes only from references to the resolved mint: a
  // proven non-mint candidate's reference must not upgrade method or time.
  const own = refs.filter(r => r.mint === mint);
  const method = own.some(r => r.method === "same_post") ? "same_post" : "same_thread";
  const first = Math.min(...own.filter(r => r.method === method).map(r => r.availableAtMs));
  // Excluding the other declared candidates needed their identity reads too:
  // the resolution is only available once those reads exist as of the cutoff.
  const excludedReadAt = Math.max(0, ...declared.filter(m => m !== mint).map(m => latestReadAt(m) ?? 0));
  // `latest` is when the identity evidence was read; `first` is when the
  // reference existed. A read after the reference is a retroactive identity:
  // valid at decision time, but it was not known when the reference appeared.
  return { status: "resolved", mint, method, availableAtMs: Math.max(first, latest, excludedReadAt),
    identityReadAtMs: latest, identityKnownBeforeReference: latest <= first };
}
