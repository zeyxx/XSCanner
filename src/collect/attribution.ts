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
  const verdict = (mint: string): "mint" | "not_mint" | "unknown" => {
    const reads = input.identities.filter(r => r.mint === mint && r.readAtMs <= input.decisionAtMs);
    if (!reads.length) return "unknown";
    const latest = Math.max(...reads.map(r => r.readAtMs));
    const accounts = reads.filter(r => r.readAtMs === latest).map(r => r.account);
    if (accounts.some(a => a.kind !== "account")) return "unknown";
    return accounts.some(a => !isMint(a)) ? "not_mint" : "mint";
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
  // reads fail closed rather than depending on input order.
  const latest = Math.max(...reads.map(r => r.readAtMs));
  const accounts = reads.filter(r => r.readAtMs === latest).map(r => r.account);
  if (accounts.some(a => a.kind !== "account")) return unresolved("identity_unavailable");
  if (accounts.some(a => !isMint(a))) return unresolved("not_a_mint");
  // Prefer direct evidence, without letting it override a conflicting address.
  const method = refs.some(r => r.method === "same_post") ? "same_post" : "same_thread";
  const first = Math.min(...refs.filter(r => r.method === method).map(r => r.availableAtMs));
  // `latest` is when the identity evidence was read; `first` is when the
  // reference existed. A read after the reference is a retroactive identity:
  // valid at decision time, but it was not known when the reference appeared.
  return { status: "resolved", mint, method, availableAtMs: Math.max(first, latest),
    identityReadAtMs: latest, identityKnownBeforeReference: latest <= first };
}
