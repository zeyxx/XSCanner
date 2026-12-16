import type { AccountRead } from "../measure.js";

/**
 * Pure Solana JSON-RPC `getAccountInfo` builder and parser (batch form).
 * No network, clock or secret. Account data bytes are only ever taken from
 * the same RPC result that carries owner and executable, as `measure.ts`
 * requires; anything malformed fails closed as `rejected`.
 */
const BASE58_KEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function buildGetAccountInfoBatch(mints: readonly string[]): string {
  const unique = [...new Set(mints)];
  if (!unique.length || unique.length > 100) throw new Error("invalid mint count");
  if (unique.some((m) => !BASE58_KEY.test(m))) throw new Error("invalid mint address");
  return JSON.stringify(
    unique.map((mint, i) => ({
      jsonrpc: "2.0",
      id: i + 1,
      method: "getAccountInfo",
      params: [mint, { encoding: "base64", commitment: "finalized" }],
    })),
  );
}

type Entry = { id?: unknown; result?: unknown; error?: unknown };

function toAccountRead(entry: Entry): AccountRead {
  if (entry.error !== undefined && entry.error !== null) return { kind: "rejected" };
  const result = entry.result;
  if (typeof result !== "object" || result === null) return { kind: "rejected" };
  const value = (result as Record<string, unknown>).value;
  if (value === null) return { kind: "absent" };
  if (typeof value !== "object" || value === undefined) return { kind: "rejected" };
  const v = value as Record<string, unknown>;
  const data = v.data;
  const owner = v.owner;
  const executable = v.executable;
  if (!Array.isArray(data) || data.length !== 2 || data[1] !== "base64" || typeof data[0] !== "string")
    return { kind: "rejected" };
  if (typeof owner !== "string" || typeof executable !== "boolean") return { kind: "rejected" };
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data[0]) || data[0].length % 4 !== 0) return { kind: "rejected" };
  const bytes = Buffer.from(data[0], "base64");
  return { kind: "account", owner, executable, data: new Uint8Array(bytes) };
}

/** Maps each requested mint (by response id) to its read. Missing ids are omitted. */
export function parseGetAccountInfoBatch(raw: unknown, mints: readonly string[]): Map<string, AccountRead> {
  const rows = Array.isArray(raw) ? raw : [raw];
  const out = new Map<string, AccountRead>();
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const entry = row as Entry;
    if (typeof entry.id !== "number" || !Number.isInteger(entry.id)) continue;
    const mint = mints[entry.id - 1];
    if (!mint || out.has(mint)) continue;
    out.set(mint, toAccountRead(entry));
  }
  return out;
}
