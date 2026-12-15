import { describe, expect, it } from "vitest";
import { qualifyMintAttribution as qualify, type MintReference, type MintIdentity } from "../src/collect/attribution.js";
import type { AccountRead } from "../src/measure.js";

// Synthetic identities, not claims about real accounts.
const a = "11111111111111111111111111111112";
const b = "11111111111111111111111111111113";
function mintAccount(): AccountRead {
  const data = new Uint8Array(82); data[45] = 1;
  return { kind: "account", owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", executable: false, data };
}
const ref = (mint = a, availableAtMs = 90, method: MintReference["method"] = "same_post"): MintReference =>
  ({ mint, availableAtMs, method });
const identity = (mint = a, readAtMs = 95, account = mintAccount()): MintIdentity =>
  ({ mint, readAtMs, account });
const run = (references: MintReference[] = [ref()], identities: MintIdentity[] = [identity()], decisionAtMs = 100) =>
  qualify({ references, identities, decisionAtMs });

describe("X3 explicit-reference gate (synthetic, offline)", () => {
  it("binds a direct reference to the existing structural mint check", () => {
    expect(run()).toEqual({status:"resolved",mint:a,method:"same_post",availableAtMs:95});
  });
  it("keeps thread attribution distinct", () => {
    expect(run([ref(a,98,"same_thread")])).toMatchObject({status:"resolved",method:"same_thread",availableAtMs:98});
  });
  it("does not resolve ticker-only or name-only evidence, even with one known mint", () => {
    expect(run([])).toEqual({status:"unresolved",reason:"no_explicit_reference"});
  });
  it("does not resolve conflicting same-second addresses", () => {
    expect(run([ref(a,90),ref(b,90)],[identity(a),identity(b)])).toMatchObject({reason:"conflicting_references"});
  });
  it("does not override conflicting thread evidence with a direct reference", () => {
    expect(run([ref(a),ref(b,91,"same_thread")])).toMatchObject({reason:"conflicting_references"});
  });
  it("excludes a future reference and does not use it to create a conflict", () => {
    expect(run([ref(a),ref(b,101)])).toEqual(run());
    expect(run([ref(a,101)])).toMatchObject({reason:"no_explicit_reference"});
  });
  it("requires identity to be available at the cutoff and bound to the exact address", () => {
    expect(run([ref()],[identity(a,101)])).toMatchObject({reason:"identity_unavailable"});
    expect(run([ref()],[identity(b)])).toMatchObject({reason:"identity_unavailable"});
    expect(run([ref()],[identity(a,95,{kind:"absent"})])).toMatchObject({reason:"identity_unavailable"});
  });
  it("rejects a token-holding account rather than treating it as a mint", () => {
    const acc = mintAccount();
    if (acc.kind !== "account") throw new Error("fixture");
    expect(run([ref()],[identity(a,95,{...acc,data:new Uint8Array(165)})])).toMatchObject({reason:"not_a_mint"});
  });
  it("rejects wrong-length decoded base58 keys even when account bytes look valid", () => {
    for (const invalid of ["2".repeat(32),"1".repeat(33),"0".repeat(32),"z".repeat(44)])
      expect(run([ref(invalid)],[identity(invalid)])).toMatchObject({reason:"invalid_address"});
  });
  it("fails closed on conflicting equally recent reads, independent of order", () => {
    const reads = [identity(),identity(a,95,{kind:"rejected"})];
    expect(run([ref()],reads)).toEqual(run([ref()],[...reads].reverse()));
    expect(run([ref()],reads)).toMatchObject({reason:"identity_unavailable"});
  });
  it("does not substitute an older valid account when the latest read is absent", () => {
    expect(run([ref()],[identity(a,94),identity(a,95,{kind:"absent"})])).toMatchObject({reason:"identity_unavailable"});
  });
  it("admits evidence at the exact cutoff and prefers direct evidence for the same mint", () => {
    expect(run([ref(a,90,"same_thread"),ref(a,100)],[identity(a,100)])).toMatchObject({status:"resolved",method:"same_post",availableAtMs:100});
  });
  it("rejects malformed timestamps", () => {
    expect(run([ref(a,NaN)])).toMatchObject({reason:"invalid_time"});
    expect(run([ref()],[identity(a,-1)])).toMatchObject({reason:"invalid_time"});
    expect(run([ref()],[identity()],Infinity)).toMatchObject({reason:"invalid_time"});
  });
});
