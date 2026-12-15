import { describe, expect, it } from "vitest";
import { buildGetAccountInfoBatch, parseGetAccountInfoBatch } from "../src/adapters/solana-rpc.js";

const MINT = "EUypfCsHHLSLgAseAfBZuP3bV1aiR4CQFvnpivQEGvAu";
const OWNER_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

describe("solana rpc getAccountInfo adapter (pure, offline)", () => {
  it("builds a single-entry JSON-RPC batch and rejects bad input", () => {
    const body = JSON.parse(buildGetAccountInfoBatch([MINT, MINT]));
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ jsonrpc: "2.0", id: 1, method: "getAccountInfo" });
    expect(body[0].params).toEqual([MINT, { encoding: "base64", commitment: "finalized" }]);
    expect(() => buildGetAccountInfoBatch([])).toThrow(/count/);
    expect(() => buildGetAccountInfoBatch(["short"])).toThrow(/address/);
    expect(() => buildGetAccountInfoBatch(Array.from({ length: 101 }, (_, i) => MINT + i))).toThrow(/count|address/);
  });

  it("decodes account bytes only from the same result that carries owner and executable", () => {
    const data = new Uint8Array(82);
    data[45] = 1;
    const map = parseGetAccountInfoBatch(
      [{ jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value: { data: [b64(data), "base64"], owner: OWNER_2022, executable: false, lamports: 1 } } }],
      [MINT],
    );
    const read = map.get(MINT);
    expect(read?.kind).toBe("account");
    if (read?.kind !== "account") throw new Error("fixture");
    expect(read.owner).toBe(OWNER_2022);
    expect(read.executable).toBe(false);
    expect(read.data).toHaveLength(82);
    expect(read.data[45]).toBe(1);
  });

  it("maps null value to absent and rpc errors or malformed shapes to rejected", () => {
    const map = parseGetAccountInfoBatch(
      [
        { jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value: null } },
        { jsonrpc: "2.0", id: 2, error: { code: -32000, message: "node behind" } },
        { jsonrpc: "2.0", id: 3, result: { value: { data: ["AA==", "base58"], owner: OWNER_2022, executable: false } } },
        { jsonrpc: "2.0", id: 4, result: { value: { data: ["@@notbase64@@", "base64"], owner: OWNER_2022, executable: false } } },
        { jsonrpc: "2.0", id: 5, result: { value: { data: ["AA==", "base64"], owner: 42, executable: false } } },
        { jsonrpc: "2.0", id: 99, result: { value: null } },
      ],
      ["A".repeat(32), "B".repeat(32), "C".repeat(32), "D".repeat(32), "E".repeat(32)],
    );
    expect(map.get("A".repeat(32))).toEqual({ kind: "absent" });
    expect(map.get("B".repeat(32))).toEqual({ kind: "rejected" });
    expect(map.get("C".repeat(32))).toEqual({ kind: "rejected" });
    expect(map.get("D".repeat(32))).toEqual({ kind: "rejected" });
    expect(map.get("E".repeat(32))).toEqual({ kind: "rejected" });
    expect(map.size).toBe(5);
  });
});
