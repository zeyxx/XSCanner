import { parseXCountsPageStrict } from "./adapters/x-counts.js";

const TOKEN_OWNERS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

/**
 * The account-data bytes must come from the same RPC getAccountInfo result as
 * owner/executable. A dataLength-only check cannot distinguish an SPL mint
 * from a token-holding account (both belong to a Token Program).
 */
export type AccountRead =
  | { kind: "account"; owner: string; executable: boolean; data: Uint8Array }
  | { kind: "rejected" }
  | { kind: "absent" };

export type CountsBin = { start: string; end: string; tweet_count: number };

export type MeasureResult =
  | { kind: "not_a_mint" }
  | { kind: "unknown"; reason: "account_unavailable" | "counts_unavailable" | "invalid_counts" | "pagination_incomplete" }
  | { kind: "measured"; bins: CountsBin[]; page: { complete: boolean } };

export type MeasureDeps = {
  now: () => Date;
  readAccount: (address: string) => Promise<AccountRead>;
  readCounts: (query: string) => Promise<unknown>;
  cache: Map<string, MeasureResult>;
};

const MINT_BASE_SIZE = 82;
const TOKEN_ACCOUNT_BASE_SIZE = 165;
const TOKEN_2022_TLV_START = TOKEN_ACCOUNT_BASE_SIZE + 1;
const TOKEN_2022_MINT_TYPE = 1;
const MULTISIG_SIZE = 355;

// ExtensionType values from the Solana token-2022 interface enum, as reviewed
// 2026-11-22. Unknown future and account-only extensions fail closed until
// independently checked; this is not a semantic decoder of extension values.
const TOKEN_2022_MINT_EXTENSIONS = new Set([
  1, 3, 4, 6, 9, 10, 12, 14, 16, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28,
]);
const KNOWN_FIXED_EXTENSION_LENGTHS = new Map([
  [3, 32], // MintCloseAuthority: OptionalNonZeroPubkey
  [9, 0],  // NonTransferable marker
  [18, 64], // MetadataPointer: authority + metadata address
]);

/**
 * Combination constraints from spl-token-2022-interface v4.0.0,
 * ExtensionType::check_for_invalid_mint_extension_combinations.
 * TLV values are NOT fully decoded by this gate.
 */
function validMintExtensionCombination(types: ReadonlySet<number>): boolean {
  const transferFee = types.has(1);
  const confidentialTransfer = types.has(4);
  const confidentialFee = types.has(16);
  const confidentialMintBurn = types.has(24);
  if (confidentialFee && !(transferFee && confidentialTransfer)) return false;
  if (transferFee && confidentialTransfer && !confidentialFee) return false;
  if (confidentialMintBurn && !confidentialTransfer) return false;
  if (types.has(25) && types.has(10)) return false; // scaled UI + interest-bearing
  if (types.has(9) && confidentialTransfer && !confidentialMintBurn) return false;
  return true;
}

/**
 * Reject truncated or contradictory Token-2022 extension headers BEFORE a
 * provider request. TLV starts at 166; u16 type and u16 payload length are LE.
 * Uninitialized (type 0) may mark zero-filled free space.
 */
function validMintTlv(data: Uint8Array): boolean {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const seen = new Set<number>();
  let offset = TOKEN_2022_TLV_START;
  while (offset < data.length) {
    // The Token-2022 parser tolerates a final byte during realloc.
    if (data.length - offset === 1) return data[offset] === 0 && validMintExtensionCombination(seen);
    const type = view.getUint16(offset, true);
    if (type === 0) {
      return data.subarray(offset).every((byte) => byte === 0) && validMintExtensionCombination(seen);
    }
    if (data.length - offset < 4 || !TOKEN_2022_MINT_EXTENSIONS.has(type) || seen.has(type)) {
      return false;
    }
    const valueLength = view.getUint16(offset + 2, true);
    const expectedLength = KNOWN_FIXED_EXTENSION_LENGTHS.get(type);
    if (expectedLength !== undefined && valueLength !== expectedLength) return false;
    const next = offset + 4 + valueLength;
    if (next > data.length) return false;
    seen.add(type);
    offset = next;
  }
  return validMintExtensionCombination(seen);
}

/**
 * Conservative structural check of the canonical SPL Mint base layout.
 * This is not a substitute for a complete Token-2022 extension decoder.
 * Mint-authority options: little-endian u32, initialized flag at byte 45.
 */
function validMintBase(data: Uint8Array): boolean {
  if (data.length < MINT_BASE_SIZE || data[45] !== 1) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const mintAuthorityOption = view.getUint32(0, true);
  const freezeAuthorityOption = view.getUint32(46, true);
  return (mintAuthorityOption === 0 || mintAuthorityOption === 1)
    && (freezeAuthorityOption === 0 || freezeAuthorityOption === 1);
}

export function isMint(account: AccountRead): boolean {
  if (account.kind !== "account" || account.executable || !TOKEN_OWNERS.has(account.owner)) {
    return false;
  }
  const data = account.data;
  if (!(data instanceof Uint8Array) || !validMintBase(data)) return false;

  // The classic SPL Token program has fixed-size Mint accounts only.
  if (account.owner === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") {
    return data.length === MINT_BASE_SIZE;
  }

  // Token-2022 mints without extensions share the 82-byte base layout.
  if (data.length === MINT_BASE_SIZE) return true;

  // Extended Token-2022 mints have 83 bytes of zero padding, then the
  // AccountType.Mint tag at byte 165, followed by zero or more TLV records.
  // An extension-free 166-byte mint is valid; 355 bytes is reserved for multisig.
  if (data.length < TOKEN_2022_TLV_START || data.length === MULTISIG_SIZE ||
      data[TOKEN_ACCOUNT_BASE_SIZE] !== TOKEN_2022_MINT_TYPE) return false;
  for (let i = MINT_BASE_SIZE; i < TOKEN_ACCOUNT_BASE_SIZE; i++) {
    if (data[i] !== 0) return false;
  }
  return validMintTlv(data);
}

// Bound retained observations; FIFO eviction is a conservative pilot policy,
// not a provider quota or a total process memory guarantee.
const MAX_CACHE_ENTRIES = 128;

export async function measureAttention(
  mint: string,
  deps: MeasureDeps,
): Promise<MeasureResult> {
  // An observation cannot be reused for an entire day when resolution is one minute.
  const minute = deps.now().toISOString().slice(0, 16);
  const key = `${mint}:${minute}`;
  const cached = deps.cache.get(key);
  if (cached) return cached;

  let account: AccountRead;
  try {
    account = await deps.readAccount(mint);
  } catch {
    return { kind: "unknown", reason: "account_unavailable" };
  }
  // An absent or failed read cannot establish that the address is not a mint.
  if (account.kind !== "account") return { kind: "unknown", reason: "account_unavailable" };
  if (!isMint(account)) return { kind: "not_a_mint" };

  let raw: unknown;
  try {
    raw = await deps.readCounts(mint);
  } catch {
    return { kind: "unknown", reason: "counts_unavailable" };
  }
  const parsed = parseXCountsPageStrict(raw);
  if (parsed === null) return { kind: "unknown", reason: "invalid_counts" };
  if (parsed.nextToken !== null) return { kind: "unknown", reason: "pagination_incomplete" };
  const result: MeasureResult = {
    kind: "measured",
    bins: parsed.bins.map(bin => ({
      start: bin.start, end: bin.end, tweet_count: bin.tweetCount,
    })),
    // Pagination only, not proof of window coverage or point-in-time availability.
    page: { complete: true },
  };
  // Keep one cached observation per mint, without unbounded minute-key growth.
  for (const previousKey of deps.cache.keys()) {
    if (previousKey.startsWith(`${mint}:`) && previousKey !== key) {
      deps.cache.delete(previousKey);
    }
  }
  deps.cache.set(key, result);
  while (deps.cache.size > MAX_CACHE_ENTRIES) {
    const oldest = deps.cache.keys().next();
    if (oldest.done) break;
    deps.cache.delete(oldest.value);
  }
  return result;
}
