import { isCanonicalPublicKey } from "./attribution.js";

/**
 * Pure text-side candidate extraction for X3. A candidate is never an
 * attribution: it only states what a post literally contains. Mint validation
 * and timeframe gating stay in `qualifyMintAttribution`. No network, clock
 * or secret.
 */
const BASE58_RUN = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g;

/** Base58 runs that decode to a canonical 32-byte key. Order of appearance, deduplicated. */
export function extractMintCandidates(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(BASE58_RUN)) {
    const candidate = match[0];
    if (isCanonicalPublicKey(candidate) && !found.includes(candidate)) found.push(candidate);
  }
  return found;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when the text shows the ticker as a standalone token (`$XYZ`, `XYZ`, case-insensitive). */
export function containsTicker(text: string, ticker: string): boolean {
  const t = ticker.trim().replace(/^\$/, "");
  if (!/^[A-Za-z0-9]{2,15}$/.test(t)) return false;
  return new RegExp(`(?<![A-Za-z0-9$])\\$?${escape(t)}(?![A-Za-z0-9])`, "i").test(text);
}

/** True when the text literally contains the token name (case-insensitive, at least 4 chars). */
export function containsName(text: string, name: string): boolean {
  const n = name.trim();
  if (n.length < 4) return false;
  return new RegExp(`(?<![A-Za-z0-9])${escape(n)}(?![A-Za-z0-9])`, "i").test(text);
}
