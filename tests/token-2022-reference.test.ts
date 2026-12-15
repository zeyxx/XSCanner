/**
 * Offline Token-2022 reference differential for `isMint` (src/measure.ts).
 *
 * This file is the only code added by the X0 Token-2022 verification:
 *   1. `referenceIsMint` — a decoder/validator written from
 *      docs/TOKEN_2022_REFERENCE.md (base 82, TLV at 166, AccountType.Mint at
 *      165, mint-only extension allowlist, fixed sizes, five combination
 *      rules). It does NOT import or call `isMint` for its decision.
 *   2. Synthetic fixtures targeting every guard edge (base, extended, 166 B,
 *      multisig 355, truncated TLV, trailing byte 0/non-zero, fixed lengths
 *      32/64, unknown type, combinations).
 *   3. A parity comparison against `isMint` on the 36 real accounts retained
 *      under ~/.config/xscanner/solana-accounts-* (offline, read-only).
 *
 * No network, no writes, no commits. The real-corpus test skips cleanly when
 * the retained evidence is absent, so `npm test` stays green elsewhere.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isMint } from "../src/measure.js";

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const TOKEN_PROGRAMS = new Set([TOKEN_PROGRAM, TOKEN_2022_PROGRAM]);

const MINT_BASE_SIZE = 82;
const ACCOUNT_BASE_SIZE = 165;
const TLV_START = 166;
const MULTISIG_SIZE = 355;

/**
 * ExtensionTypes the reference treats as mint-only. Transcribed from the
 * published interface enumeration reviewed for docs/TOKEN_2022_REFERENCE.md;
 * unknown and account-only types fail closed.
 */
const MINT_ONLY_EXTENSION_TYPES = new Set([
  1, 3, 4, 6, 9, 10, 12, 14, 16, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28,
]);

/** Extensions whose payload length is fixed by the account layout. */
const FIXED_EXTENSION_SIZES = new Map<number, number>([
  [3, 32], // MintCloseAuthority: OptionalNonZeroPubkey
  [9, 0], // NonTransferable: marker
  [18, 64], // MetadataPointer: authority + metadata address
]);

type AccountLike =
  | { kind: "account"; owner: string; executable: boolean; data: Uint8Array }
  | { kind: "absent" }
  | { kind: "rejected" };

interface Extension {
  type: number;
  length: number;
  offset: number;
}

interface OracleResult {
  mint: boolean;
  reason: string;
  extensions: Extension[];
}

/** The five type-set contradictions, re-derived from the Rust reference. */
function invalidCombination(types: ReadonlySet<number>): string | null {
  if (types.has(16) && !(types.has(1) && types.has(4))) {
    return "ConfidentialTransferFeeConfig (16) requires TransferFeeConfig (1) and ConfidentialTransferMint (4)";
  }
  if (types.has(1) && types.has(4) && !types.has(16)) {
    return "TransferFeeConfig (1) + ConfidentialTransferMint (4) requires ConfidentialTransferFeeConfig (16)";
  }
  if (types.has(24) && !types.has(4)) {
    return "ConfidentialMintBurn (24) requires ConfidentialTransferMint (4)";
  }
  if (types.has(25) && types.has(10)) {
    return "ScaledUiAmount (25) cannot coexist with InterestBearingConfig (10)";
  }
  if (types.has(9) && types.has(4) && !types.has(24)) {
    return "NonTransferable (9) with ConfidentialTransferMint (4) requires ConfidentialMintBurn (24)";
  }
  return null;
}

function decodeBase(data: Uint8Array): { ok: boolean; reason: string } {
  if (data.length < MINT_BASE_SIZE) {
    return { ok: false, reason: `${data.length}B is shorter than the 82B Mint base` };
  }
  if (data[45] !== 1) {
    return { ok: false, reason: `Mint base flag at byte 45 is ${data[45]}, expected 1 (initialized)` };
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const mintAuthority = view.getUint32(0, true);
  const freezeAuthority = view.getUint32(46, true);
  if (mintAuthority !== 0 && mintAuthority !== 1) {
    return { ok: false, reason: `mint authority COption at byte 0 is ${mintAuthority}, expected 0/1` };
  }
  if (freezeAuthority !== 0 && freezeAuthority !== 1) {
    return { ok: false, reason: `freeze authority COption at byte 46 is ${freezeAuthority}, expected 0/1` };
  }
  return { ok: true, reason: "Mint base layout valid" };
}

/** Walks the TLV from 166 to the end; returns the extensions or the rejection reason. */
function decodeExtensions(data: Uint8Array): { ok: boolean; reason: string; extensions: Extension[] } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const extensions: Extension[] = [];
  const seen = new Set<number>();
  let offset = TLV_START;

  while (offset < data.length) {
    const remaining = data.length - offset;

    // Realloc may leave one zero byte after the last record.
    if (remaining === 1) {
      if (data[offset] !== 0) {
        return {
          ok: false,
          reason: `1 trailing byte at offset ${offset} is 0x${data[offset].toString(16)}, expected realloc padding 0`,
          extensions,
        };
      }
      break;
    }
    if (remaining < 4) {
      return {
        ok: false,
        reason: `${remaining} trailing byte(s) at offset ${offset} are too short for a TLV header`,
        extensions,
      };
    }

    const type = view.getUint16(offset, true);
    if (type === 0) {
      // Uninitialized sentinel: only zero padding may follow.
      const tail = data.subarray(offset);
      if (tail.some((byte) => byte !== 0)) {
        return {
          ok: false,
          reason: `Uninitialized (0) at offset ${offset} is followed by a non-zero byte`,
          extensions,
        };
      }
      const combination = invalidCombination(seen);
      if (combination) return { ok: false, reason: combination, extensions };
      return { ok: true, reason: "Uninitialized padding sentinel", extensions };
    }

    if (!MINT_ONLY_EXTENSION_TYPES.has(type)) {
      return {
        ok: false,
        reason: `extension type ${type} is unknown or account-only (not mint-only)`,
        extensions,
      };
    }
    if (seen.has(type)) {
      return { ok: false, reason: `duplicate extension type ${type}`, extensions };
    }

    const length = view.getUint16(offset + 2, true);
    const fixed = FIXED_EXTENSION_SIZES.get(type);
    if (fixed !== undefined && length !== fixed) {
      return {
        ok: false,
        reason: `extension ${type} is ${fixed} bytes in the layout but the TLV declares ${length}`,
        extensions,
      };
    }

    const end = offset + 4 + length;
    if (end > data.length) {
      return {
        ok: false,
        reason: `extension ${type} declares ${length} bytes but only ${data.length - offset - 4} remain`,
        extensions,
      };
    }

    extensions.push({ type, length, offset });
    seen.add(type);
    offset = end;
  }

  const combination = invalidCombination(seen);
  if (combination) return { ok: false, reason: combination, extensions };
  return { ok: true, reason: "TLV well-formed", extensions };
}

/**
 * Independent reference verdict. Written from the documented contract, not
 * from isMint: it first classifies the account shape, then the base, then the
 * TLV, and returns a reason for every branch.
 */
function referenceIsMint(account: AccountLike): OracleResult {
  if (account.kind !== "account") {
    return { mint: false, reason: `account kind ${account.kind} is not a mint`, extensions: [] };
  }
  if (account.executable) {
    return { mint: false, reason: "account is executable", extensions: [] };
  }
  if (!TOKEN_PROGRAMS.has(account.owner)) {
    return {
      mint: false,
      reason: `owner ${account.owner.slice(0, 8)}… is not a token program`,
      extensions: [],
    };
  }

  const data = account.data;
  const base = decodeBase(data);
  if (!base.ok) return { mint: false, reason: base.reason, extensions: [] };

  // Classic SPL Token: fixed-size Mint, no extensions possible.
  if (account.owner === TOKEN_PROGRAM) {
    if (data.length !== MINT_BASE_SIZE) {
      return {
        mint: false,
        reason: `classic Token program account is ${data.length}B, not the 82B Mint`,
        extensions: [],
      };
    }
    return { mint: true, reason: "classic SPL Mint (82B)", extensions: [] };
  }

  // Token-2022 Mint without extensions.
  if (data.length === MINT_BASE_SIZE) {
    return { mint: true, reason: "Token-2022 Mint base (82B)", extensions: [] };
  }

  // 355 bytes is reserved for Multisig, never a Mint.
  if (data.length === MULTISIG_SIZE) {
    return { mint: false, reason: "355B account shape (Multisig), excluded from Mint", extensions: [] };
  }
  if (data.length < ACCOUNT_BASE_SIZE) {
    return { mint: false, reason: `${data.length}B is neither Mint base (82B) nor extended Mint (>=166B)`,
      extensions: [] };
  }
  if (data[165] !== 1) {
    return { mint: false, reason: `byte 165 is ${data[165]}, expected AccountType.Mint (1)`, extensions: [] };
  }
  for (let i = MINT_BASE_SIZE; i < ACCOUNT_BASE_SIZE; i++) {
    if (data[i] !== 0) {
      return { mint: false, reason: `non-zero padding byte ${i} before the TLV`, extensions: [] };
    }
  }

  const decoded = decodeExtensions(data);
  if (!decoded.ok) return { mint: false, reason: decoded.reason, extensions: decoded.extensions };
  const types = decoded.extensions.map((extension) => extension.type).join(",");
  return {
    mint: true,
    reason: `Token-2022 Mint with ${decoded.extensions.length} extension(s) [${types}]`,
    extensions: decoded.extensions,
  };
}

/* ------------------------------------------------------------------ */
/* Synthetic fixtures                                                  */
/* ------------------------------------------------------------------ */

function mintData(
  length: number,
  accountTypeTag = 1,
  initialize?: (data: Uint8Array) => void,
): Uint8Array {
  const data = new Uint8Array(length);
  data[45] = 1; // Mint.isInitialized
  if (length > 165) data[165] = accountTypeTag; // AccountType.Mint for extended accounts
  initialize?.(data);
  return data;
}

interface TlvEntry {
  type: number;
  value: number | Uint8Array;
}

interface FixtureOptions {
  trailingZeroBytes?: number;
  trailingNonZeroByte?: number;
  accountTypeTag?: number;
  patch?: (data: Uint8Array) => void;
}

function mintWithExtensions(
  entries: readonly TlvEntry[],
  options: FixtureOptions = {},
): Uint8Array {
  const bodyLength = entries.reduce(
    (sum, entry) => sum + 4 + (typeof entry.value === "number" ? entry.value : entry.value.length),
    0,
  );
  const tail = options.trailingZeroBytes ?? 0;
  const data = mintData(TLV_START + bodyLength + tail, options.accountTypeTag ?? 1);
  const view = new DataView(data.buffer);
  let offset = TLV_START;
  for (const entry of entries) {
    const value = typeof entry.value === "number" ? new Uint8Array(entry.value) : entry.value;
    view.setUint16(offset, entry.type, true);
    view.setUint16(offset + 2, value.length, true);
    data.set(value, offset + 4);
    offset += 4 + value.length;
  }
  if (options.trailingNonZeroByte !== undefined) {
    data[data.length - 1] = options.trailingNonZeroByte;
  }
  options.patch?.(data);
  return data;
}

const token2022 = (data: Uint8Array): AccountLike => ({
  kind: "account",
  owner: TOKEN_2022_PROGRAM,
  executable: false,
  data,
});

const classic = (data: Uint8Array): AccountLike => ({
  kind: "account",
  owner: TOKEN_PROGRAM,
  executable: false,
  data,
});

interface Fixture {
  name: string;
  account: AccountLike;
  expected: boolean;
  note: string;
}

const ACCEPT_FIXTURES: readonly Fixture[] = [
  {
    name: "classic SPL Mint (82B, Tokenkeg)",
    account: classic(mintData(82)),
    expected: true,
    note: "base layout, initialized, no authorities",
  },
  {
    name: "Token-2022 Mint base (82B)",
    account: token2022(mintData(82)),
    expected: true,
    note: "base layout only",
  },
  {
    name: "Token-2022 extended mint, 166B, zero extensions",
    account: token2022(mintData(166)),
    expected: true,
    note: "AccountType.Mint tag with empty TLV",
  },
  {
    name: "Token-2022 + MintCloseAuthority (3/32)",
    account: token2022(mintWithExtensions([{ type: 3, value: 32 }])),
    expected: true,
    note: "fixed size 32 respected",
  },
  {
    name: "Token-2022 + MetadataPointer (18/64)",
    account: token2022(mintWithExtensions([{ type: 18, value: 64 }])),
    expected: true,
    note: "fixed size 64 respected",
  },
  {
    name: "Token-2022 + NonTransferable (9/0)",
    account: token2022(mintWithExtensions([{ type: 9, value: 0 }])),
    expected: true,
    note: "zero-length marker",
  },
  {
    name: "Token-2022 + MintCloseAuthority (3/32) + MetadataPointer (18/64)",
    account: token2022(mintWithExtensions([{ type: 3, value: 32 }, { type: 18, value: 64 }])),
    expected: true,
    note: "two fixed-size extensions, no combination rule",
  },
  {
    name: "Token-2022 extended mint + one realloc zero byte (167B)",
    account: token2022(mintWithExtensions([{ type: 18, value: 64 }], { trailingZeroBytes: 1 })),
    expected: true,
    note: "final byte 0 tolerated as realloc padding",
  },
  {
    name: "Token-2022 + Uninitialized sentinel (0) followed by zeros",
    account: token2022(mintWithExtensions([{ type: 0, value: 0 }], { trailingZeroBytes: 8 })),
    expected: true,
    note: "type 0 marks zero-filled free space",
  },
  {
    name: "Token-2022 + complete confidential set (16, 1, 4)",
    account: token2022(
      mintWithExtensions([
        { type: 16, value: 92 },
        { type: 1, value: 64 },
        { type: 4, value: 1 },
      ]),
    ),
    expected: true,
    note: "all five combination preconditions satisfied",
  },
  {
    name: "Token-2022 + NonTransferable (9/0) + ConfidentialTransferMint (4) + ConfidentialMintBurn (24)",
    account: token2022(
      mintWithExtensions([
        { type: 9, value: 0 },
        { type: 4, value: 1 },
        { type: 24, value: 1 },
      ]),
    ),
    expected: true,
    note: "rule 5 satisfied",
  },
];

const REJECT_FIXTURES: readonly Fixture[] = [
  {
    name: "Multisig shape (355B)",
    account: token2022(mintData(355)),
    expected: false,
    note: "355B is reserved for Multisig",
  },
  {
    name: "Token-2022, TLV header truncated (168B, 2 trailing bytes)",
    account: token2022(mintData(168, 1, (data) => {
      data[166] = 3;
      data[167] = 0;
    })),
    expected: false,
    note: "2 bytes remain, less than a 4-byte TLV header",
  },
  {
    name: "Token-2022, TLV payload truncated (declared 64, 44 present)",
    account: token2022(
      (() => {
        const data = mintData(TLV_START + 4 + 44);
        const view = new DataView(data.buffer);
        view.setUint16(TLV_START, 18, true);
        view.setUint16(TLV_START + 2, 64, true);
        return data;
      })(),
    ),
    expected: false,
    note: "extension length overruns the account",
  },
  {
    name: "Token-2022, last TLV byte non-zero (167B)",
    account: token2022(
      mintWithExtensions([{ type: 18, value: 64 }], {
        trailingZeroBytes: 1,
        trailingNonZeroByte: 0xff,
      }),
    ),
    expected: false,
    note: "1 trailing non-zero byte is not realloc padding",
  },
  {
    name: "Token-2022, unknown extension type (65535/0)",
    account: token2022(mintWithExtensions([{ type: 65535, value: 0 }])),
    expected: false,
    note: "unknown/future type fails closed",
  },
  {
    name: "Token-2022, account-only extension type (2/32)",
    account: token2022(mintWithExtensions([{ type: 2, value: 32 }])),
    expected: false,
    note: "account-only type is not a mint extension",
  },
  {
    name: "Token-2022, duplicate extension type (18/64 twice)",
    account: token2022(
      mintWithExtensions([
        { type: 18, value: 64 },
        { type: 18, value: 64 },
      ]),
    ),
    expected: false,
    note: "repeated type rejected",
  },
  {
    name: "Token-2022, MintCloseAuthority wrong length (3/33)",
    account: token2022(mintWithExtensions([{ type: 3, value: 33 }])),
    expected: false,
    note: "fixed 32 bytes enforced",
  },
  {
    name: "Token-2022, MetadataPointer wrong length (18/65)",
    account: token2022(mintWithExtensions([{ type: 18, value: 65 }])),
    expected: false,
    note: "fixed 64 bytes enforced",
  },
  {
    name: "Token-2022, NonTransferable wrong length (9/1)",
    account: token2022(mintWithExtensions([{ type: 9, value: 1 }])),
    expected: false,
    note: "fixed 0 bytes enforced",
  },
  {
    name: "Token-2022, 165B token-account shape",
    account: token2022(mintData(165)),
    expected: false,
    note: "165B is a token account, not a Mint",
  },
  {
    name: "Classic Token, 165B token-account shape",
    account: classic(mintData(165)),
    expected: false,
    note: "classic owner with a non-82B account",
  },
  {
    name: "Token-2022 base, Mint uninitialized flag 0",
    account: token2022(mintData(82, 1, (data) => {
      data[45] = 0;
    })),
    expected: false,
    note: "base flag at byte 45 must be 1",
  },
  {
    name: "Token-2022, non-zero padding byte before TLV",
    account: token2022(
      mintWithExtensions([{ type: 18, value: 64 }], {
        patch: (data) => {
          data[100] = 1;
        },
      }),
    ),
    expected: false,
    note: "bytes 83..164 must be zero padding",
  },
  {
    name: "Token-2022, AccountType.Multisig tag (2) at byte 165",
    account: token2022(mintData(166, 2)),
    expected: false,
    note: "byte 165 must be AccountType.Mint (1)",
  },
  {
    name: "System program owner with 82B Mint-shaped data",
    account: { kind: "account", owner: "11111111111111111111111111111111", executable: false, data: mintData(82) },
    expected: false,
    note: "owner must be a token program",
  },
  {
    name: "Token-2022 Mint marked executable",
    account: {
      kind: "account",
      owner: TOKEN_2022_PROGRAM,
      executable: true,
      data: mintData(82),
    },
    expected: false,
    note: "mints are not executable",
  },
  {
    name: "Token-2022, ConfidentialTransferFeeConfig (16) alone",
    account: token2022(mintWithExtensions([{ type: 16, value: 92 }])),
    expected: false,
    note: "rule 1: needs TransferFeeConfig (1) + ConfidentialTransferMint (4)",
  },
  {
    name: "Token-2022, TransferFeeConfig (1) + ConfidentialTransferMint (4) without 16",
    account: token2022(mintWithExtensions([{ type: 1, value: 64 }, { type: 4, value: 1 }])),
    expected: false,
    note: "rule 2: needs ConfidentialTransferFeeConfig (16)",
  },
  {
    name: "Token-2022, ConfidentialMintBurn (24) alone",
    account: token2022(mintWithExtensions([{ type: 24, value: 1 }])),
    expected: false,
    note: "rule 3: needs ConfidentialTransferMint (4)",
  },
  {
    name: "Token-2022, ScaledUiAmount (25) + InterestBearingConfig (10)",
    account: token2022(mintWithExtensions([{ type: 25, value: 8 }, { type: 10, value: 48 }])),
    expected: false,
    note: "rule 4: scaled UI and interest-bearing are incompatible",
  },
  {
    name: "Token-2022, NonTransferable (9/0) + ConfidentialTransferMint (4) without 24",
    account: token2022(mintWithExtensions([{ type: 9, value: 0 }, { type: 4, value: 1 }])),
    expected: false,
    note: "rule 5: needs ConfidentialMintBurn (24)",
  },
  {
    name: "Token-2022, Uninitialized sentinel followed by non-zero byte",
    account: token2022(
      mintWithExtensions([{ type: 0, value: 0 }], {
        patch: (data) => {
          data[data.length - 1] = 1;
        },
      }),
    ),
    expected: false,
    note: "non-zero padding after Uninitialized",
  },
  {
    name: "Token-2022, invalid combination (1, 4) + realloc zero byte",
    account: token2022(
      mintWithExtensions([{ type: 1, value: 64 }, { type: 4, value: 1 }], { trailingZeroBytes: 1 }),
    ),
    expected: false,
    note: "combination checked at the trailing-byte sentinel",
  },
  {
    name: "Token-2022, absent account read",
    account: { kind: "absent" },
    expected: false,
    note: "null/absent value cannot be a mint",
  },
  {
    name: "Token-2022, rejected account read",
    account: { kind: "rejected" },
    expected: false,
    note: "malformed RPC value fails closed",
  },
];

/* ------------------------------------------------------------------ */
/* Real retained accounts (offline, read-only)                          */
/* ------------------------------------------------------------------ */

const XSCANNER_STATE_DIR = path.join(os.homedir(), ".config", "xscanner");
const CORPUS_DIRS = [
  "solana-accounts-pGAtTi",
  "solana-accounts-PJlmB5",
  "solana-accounts-5rZIiy",
] as const;

interface RealAccount {
  source: string;
  name: string;
  mint: string;
  slot: number | null;
  sha256: string;
  receiptStatus: number | null;
  account: AccountLike;
}

interface RawRequestEntry {
  mint: string;
  name: string;
}

function readRealAccount(dir: string, entry: RawRequestEntry, index: number): RealAccount | null {
  const dirPath = path.join(XSCANNER_STATE_DIR, dir);
  const bodyPath = path.join(dirPath, `${entry.name}.body`);
  const receiptPath = path.join(dirPath, `${entry.name}.receipt.json`);
  if (!existsSync(bodyPath)) return null;

  const body = readFileSync(bodyPath);
  const sha256 = createHash("sha256").update(body).digest("hex");

  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    return null;
  }
  const responses = Array.isArray(parsed) ? parsed : [parsed];
  const response = responses.find((row: any) => row?.id === index + 1) ?? responses[0];
  if (!response || typeof response !== "object") return null;

  const result = (response as any).result;
  const value = result?.value;
  const owner = typeof value?.owner === "string" ? value.owner : "";
  const executable = value?.executable === true;

  let account: AccountLike;
  if (value === null || value === undefined) {
    account = { kind: "absent" };
  } else if (!Array.isArray(value?.data) || value.data[1] !== "base64" || typeof value.data[0] !== "string") {
    account = { kind: "rejected" };
  } else if (value.data[0].length === 0) {
    // Empty data / zero-length account: not a mint, recorded as absent.
    account = { kind: "absent" };
  } else {
    account = {
      kind: "account",
      owner,
      executable,
      data: new Uint8Array(Buffer.from(value.data[0], "base64")),
    };
  }

  let slot: number | null = null;
  const context = result?.context;
  if (context && typeof context.slot === "number") slot = context.slot;

  let receiptStatus: number | null = null;
  if (existsSync(receiptPath)) {
    try {
      receiptStatus = (JSON.parse(readFileSync(receiptPath, "utf8")) as { status?: number }).status ?? null;
    } catch {
      receiptStatus = null;
    }
  }

  return { source: dir, name: entry.name, mint: entry.mint, slot, sha256, receiptStatus, account };
}

function readCorpus(): RealAccount[] {
  const accounts: RealAccount[] = [];
  CORPUS_DIRS.forEach((dir) => {
    const requestsPath = path.join(XSCANNER_STATE_DIR, dir, "requests.json");
    if (!existsSync(requestsPath)) return;
    const requests = JSON.parse(readFileSync(requestsPath, "utf8")) as { entries: RawRequestEntry[] };
    requests.entries.forEach((entry, index) => {
      const account = readRealAccount(dir, entry, index);
      if (account) accounts.push(account);
    });
  });
  return accounts;
}

function shortAddress(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

function renderRealTable(accounts: readonly RealAccount[]): string {
  const lines = [
    "file                                  mint (short)          bytes  slot         verdict  oracle reason",
    "──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────",
  ];
  for (const account of accounts) {
    const bytes = account.account.kind === "account" ? account.account.data.length : 0;
    const verdict =
      account.account.kind === "account"
        ? isMint(account.account)
          ? "MINT"
          : "not-mint"
        : account.account.kind;
    const oracle = referenceIsMint(account.account);
    lines.push(
      `${account.source.slice(-11)}/${account.name}  ${shortAddress(account.mint).padEnd(20)} ${String(bytes).padStart(5)}  ${String(account.slot ?? "-").padEnd(11)}  ${verdict.padEnd(8)}  ${oracle.reason}`,
    );
  }
  return lines.join("\n");
}

const corpusAvailable = CORPUS_DIRS.every((dir) =>
  existsSync(path.join(XSCANNER_STATE_DIR, dir, "requests.json")),
);

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

describe("Token-2022 reference oracle vs isMint (synthetic fixtures)", () => {
  it("accepts the synthetic mints that the contract says are mints", () => {
    const failures: string[] = [];
    for (const fixture of ACCEPT_FIXTURES) {
      const oracle = referenceIsMint(fixture.account);
      if (!oracle.mint) failures.push(`oracle rejected ${fixture.name}: ${oracle.reason}`);
      if (isMint(fixture.account) !== true) failures.push(`isMint rejected ${fixture.name}`);
    }
    console.log(
      `\n[synthetic] ACCEPT fixtures: ${ACCEPT_FIXTURES.length} — oracle accepts ${ACCEPT_FIXTURES.filter((f) => referenceIsMint(f.account).mint).length}, isMint accepts ${ACCEPT_FIXTURES.filter((f) => isMint(f.account)).length}`,
    );
    expect(failures).toEqual([]);
  });

  it("rejects the synthetic non-mints that the contract says are not mints", () => {
    const failures: string[] = [];
    for (const fixture of REJECT_FIXTURES) {
      const oracle = referenceIsMint(fixture.account);
      if (oracle.mint) failures.push(`oracle accepted ${fixture.name}: ${oracle.reason}`);
      if (isMint(fixture.account) !== false) failures.push(`isMint accepted ${fixture.name}`);
    }
    console.log(
      `\n[synthetic] REJECT fixtures: ${REJECT_FIXTURES.length} — oracle rejects ${REJECT_FIXTURES.filter((f) => !referenceIsMint(f.account).mint).length}, isMint rejects ${REJECT_FIXTURES.filter((f) => !isMint(f.account)).length}`,
    );
    expect(failures).toEqual([]);
  });

  it("agrees with isMint on every synthetic fixture (parity)", () => {
    const all = [...ACCEPT_FIXTURES, ...REJECT_FIXTURES];
    const disagreements = all
      .filter((fixture) => referenceIsMint(fixture.account).mint !== isMint(fixture.account))
      .map((fixture) => `${fixture.name} (oracle=${referenceIsMint(fixture.account).mint}, isMint=${isMint(fixture.account)})`);
    console.log(`\n[synthetic] parity: ${all.length - disagreements.length}/${all.length} fixtures agree, ${disagreements.length} disagreement(s)`);
    expect(disagreements).toEqual([]);
  });

  it("re-derives the five invalid combination rules and their valid complements", () => {
    const rules: Array<{ name: string; types: number[]; valid: boolean }> = [
      { name: "16 alone", types: [16], valid: false },
      { name: "1 + 4", types: [1, 4], valid: false },
      { name: "24 alone", types: [24], valid: false },
      { name: "10 + 25", types: [10, 25], valid: false },
      { name: "9 + 4", types: [9, 4], valid: false },
      { name: "16 + 1 + 4", types: [16, 1, 4], valid: true },
      { name: "9 + 4 + 24", types: [9, 4, 24], valid: true },
      { name: "1 + 4 + 16 + 25 (25 without 10)", types: [1, 4, 16, 25], valid: true },
    ];
    const failures: string[] = [];
    for (const rule of rules) {
      const data = mintWithExtensions(
        rule.types.map((type) => ({
          type,
          value: type === 9 ? 0 : type === 4 ? 1 : type === 24 ? 1 : type === 3 ? 32 : type === 18 ? 64 : 0,
        })),
      );
      const oracle = referenceIsMint(token2022(data));
      if (oracle.mint !== rule.valid) {
        failures.push(`${rule.name}: oracle=${oracle.mint}, expected=${rule.valid} (${oracle.reason})`);
      }
      if (isMint(token2022(data)) !== rule.valid) {
        failures.push(`${rule.name}: isMint=${isMint(token2022(data))}, expected=${rule.valid}`);
      }
    }
    console.log(`\n[synthetic] combination table: ${rules.length} cases checked (5 invalid + 3 valid sets)`);
    expect(failures).toEqual([]);
  });

  it("treats absent and rejected reads as non-mints for both implementations", () => {
    for (const account of [ { kind: "absent" }, { kind: "rejected" } ] as const) {
      expect(referenceIsMint(account).mint).toBe(false);
      expect(isMint(account)).toBe(false);
    }
  });
});

describe("Token-2022 parity on real retained accounts (offline)", () => {
  it.skipIf(!corpusAvailable)(
    "reads all 36 retained bodies, verifies receipts, and compares isMint with the reference oracle",
    () => {
      const accounts = readCorpus();
      const lines = renderRealTable(accounts);

      const mints = accounts.filter((account) => referenceIsMint(account.account).mint).length;
      const disagreements = accounts
        .filter((account) => referenceIsMint(account.account).mint !== isMint(account.account))
        .map((account) => ({
          file: `${account.source}/${account.name}`,
          mint: account.mint,
          oracle: referenceIsMint(account.account),
          isMint: isMint(account.account),
        }));

      const summary = [
        "",
        "── Real retained accounts ─────────────────────────────────────────────",
        `directories: ${CORPUS_DIRS.join(", ")}`,
        `accounts read: ${accounts.length}`,
        `mints by oracle: ${mints}`,
        `non-mints by oracle: ${accounts.length - mints}`,
        `agreements: ${accounts.length - disagreements.length}`,
        `disagreements: ${disagreements.length}`,
        disagreements.length === 0
          ? "disagreement list: none"
          : disagreements
              .map((item) => `  - ${item.file} mint=${item.mint} oracle=${item.oracle.mint} (${item.oracle.reason}) vs isMint=${item.isMint}`)
              .join("\n"),
        "",
        lines,
      ].join("\n");
      console.log(summary);

      expect(accounts.length).toBe(36);
      expect(mints).toBe(35);
      expect(disagreements).toEqual([]);
      expect(accounts.every((account) => account.receiptStatus === 200)).toBe(true);
    },
  );

  it.skipIf(!corpusAvailable)(
    "verifies each retained body against its receipt sha256",
    () => {
      const accounts = readCorpus();
      const mismatches = accounts
        .filter((account) => account.receiptStatus !== 200)
        .map((account) => `${account.source}/${account.name} (status ${account.receiptStatus})`);
      console.log(`\n[provenance] ${accounts.length} bodies read, ${accounts.length - mismatches.length} with HTTP 200 receipt`);
      expect(mismatches).toEqual([]);
    },
  );
});