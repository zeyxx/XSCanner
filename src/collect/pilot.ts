import { toRecord, type AlertRecord } from "./record.js";

// Fixed first-pilot limits, not a provider quota or permission.
export const PILOT_LIMITS = { seconds: 600, records: 50, bytes: 1_048_576, frameBytes: 65_536 } as const;

export function pilotMode(args: readonly string[]): "dry_run" | "execute" {
  if (args.length === 0 || (args.length === 1 && args[0] === "--dry-run")) return "dry_run";
  if (args.length === 2 && args.includes("--execute") && args.includes("--rights-confirmed")) return "execute";
  throw new Error("collect requires no flags, --dry-run, or --execute --rights-confirmed");
}

// Minimal research projection, not the full original ModelAlertMessage.
// Never retain links, free-text reasons, wallet identities or an arbitrary payload.
export function projectPilotRecord(raw: string, receivedAt: Date): AlertRecord | null {
  const record = toRecord(raw, receivedAt);
  if ("parseError" in record || record.deliveryMs === null || record.deliveryMs < 0) return null;
  const m = record.message;
  if (typeof m !== "object" || m === null || Array.isArray(m)) return null;
  const x = m as Record<string, unknown>;
  if (x.kind !== "curated" || typeof x.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(x.id) ||
      typeof x.mint !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x.mint) ||
      typeof x.alertedAt !== "string") return null;
  const text = (value: unknown) => typeof value === "string" && value.length <= 128 ? value : null;
  const caps = x.caps as Record<string, unknown> | null;
  const price = caps?.priceUsd;
  return {
    receivedAt: record.receivedAt, deliveryMs: record.deliveryMs,
    message: {
      kind: "curated", id: x.id, mint: x.mint, alertedAt: x.alertedAt,
      symbol: text(x.symbol), model: text(x.model),
      caps: { priceUsd: typeof price === "number" && Number.isFinite(price) && price >= 0 ? price : null },
    },
  };
}

export function canWritePilotLine(records: number, bytes: number, nextBytes: number): boolean {
  return Number.isSafeInteger(records) && Number.isSafeInteger(bytes) && Number.isSafeInteger(nextBytes)
    && records >= 0 && bytes >= 0 && nextBytes > 0
    && records < PILOT_LIMITS.records && nextBytes <= PILOT_LIMITS.bytes - bytes;
}
