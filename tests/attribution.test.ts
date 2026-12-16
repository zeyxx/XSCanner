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
    expect(run()).toEqual({status:"resolved",mint:a,method:"same_post",availableAtMs:95,identityReadAtMs:95,identityKnownBeforeReference:false});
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

describe("X3 Token-2022 parity (synthetic structural evidence)", () => {
  const owner = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  function account(data: Uint8Array): AccountRead {
    return { kind: "account", owner, executable: false, data };
  }
  function base(length = 82): Uint8Array {
    const data = new Uint8Array(length);
    data[45] = 1;
    if (length >= 166) data[165] = 1;
    return data;
  }
  function tlv(type: number, length: number): Uint8Array {
    const data = base(170 + length);
    const view = new DataView(data.buffer);
    view.setUint16(166, type, true);
    view.setUint16(168, length, true);
    return data;
  }
  it("accepts a Token-2022 base mint", () => {
    expect(run([ref()], [identity(a,95,account(base()))])).toEqual(run());
  });
  it("accepts structurally valid mint-only extensions in either reference context", () => {
    for (const data of [tlv(3,32),tlv(9,0),tlv(18,64)]) {
      for (const method of ["same_post","same_thread"] as const) {
        expect(run([ref(a,90,method)], [identity(a,95,account(data))])).toMatchObject({status:"resolved",mint:a,method});
      }
    }
  });
  it("rejects Token-2022 holding accounts and multisig", () => {
    const holding = base(170); holding[165] = 2;
    for (const data of [base(165),holding,base(355)])
      expect(run([ref()], [identity(a,95,account(data))])).toMatchObject({reason:"not_a_mint"});
  });
  it("rejects malformed, account-only or unsupported extension layouts", () => {
    const truncated = tlv(18,64).slice(0,-1);
    const wrongLength = tlv(18,63);
    for (const data of [truncated,wrongLength,tlv(2,8),tlv(65535,0),tlv(16,0)])
      expect(run([ref()], [identity(a,95,account(data))])).toMatchObject({reason:"not_a_mint"});
  });
  it("does not bypass conflicting references or future reads for Token-2022", () => {
    const acc = account(tlv(18,64));
    expect(run([ref(a),ref(b)],[identity(a,95,acc),identity(b)])).toMatchObject({reason:"conflicting_references"});
    expect(run([ref()],[identity(a,101,acc)])).toMatchObject({reason:"identity_unavailable"});
  });
});

describe("X3 identity-proven non-mint candidates (synthetic, offline)", () => {
  const wallet = (): AccountRead => ({ kind: "account", owner: "11111111111111111111111111111111", executable: false, data: new Uint8Array(0) });
  it("drops a proven wallet address and resolves the single real mint in the same post", () => {
    expect(qualify({
      decisionAtMs: 100,
      references: [ref(a, 90, "same_post"), ref(b, 90, "same_post")],
      identities: [identity(b, 95, wallet()), identity(a, 96)],
    })).toEqual({ status: "resolved", mint: a, method: "same_post", availableAtMs: 96, identityReadAtMs: 96, identityKnownBeforeReference: false });
  });
  it("keeps ambiguity when two real mints remain alongside a wallet", () => {
    const c = "11111111111111111111111111111114";
    expect(qualify({
      decisionAtMs: 100,
      references: [ref(a), ref(b), ref(c)],
      identities: [identity(a), identity(b), identity(c, 95, wallet())],
    })).toMatchObject({ reason: "conflicting_references" });
  });
  it("reports not_a_mint when every referenced address is proven non-mint", () => {
    expect(qualify({
      decisionAtMs: 100,
      references: [ref(a)],
      identities: [identity(a, 95, wallet())],
    })).toEqual({ status: "unresolved", reason: "not_a_mint" });
  });
  it("does not drop an address whose identity is unknown or only rejected", () => {
    expect(qualify({
      decisionAtMs: 100,
      references: [ref(a), ref(b)],
      identities: [identity(a)],
    })).toMatchObject({ reason: "conflicting_references" });
    expect(qualify({
      decisionAtMs: 100,
      references: [ref(a), ref(b)],
      identities: [identity(a), identity(b, 95, { kind: "rejected" })],
    })).toMatchObject({ reason: "conflicting_references" });
  });
});

describe("X3 identity provenance flag (synthetic, offline)", () => {
  it("reports identityKnownBeforeReference=true when the read precedes the reference", () => {
    expect(qualify({ decisionAtMs: 100, references: [ref(a, 90)], identities: [identity(a, 80)] }))
      .toEqual({ status: "resolved", mint: a, method: "same_post", availableAtMs: 90,
        identityReadAtMs: 80, identityKnownBeforeReference: true });
  });
  it("reports identityKnownBeforeReference=false for a retroactive identity read", () => {
    expect(qualify({ decisionAtMs: 100, references: [ref(a, 90)], identities: [identity(a, 95)] }))
      .toEqual({ status: "resolved", mint: a, method: "same_post", availableAtMs: 95,
        identityReadAtMs: 95, identityKnownBeforeReference: false });
  });
  it("uses the chosen method's earliest reference for the flag", () => {
    // Read at 85 precedes the same_post reference at 95 (chosen method), even
    // though a same_thread reference from 80 exists earlier.
    const result = qualify({ decisionAtMs: 100, references: [ref(a, 95, "same_post"), ref(a, 80, "same_thread")],
      identities: [identity(a, 85)] });
    expect(result).toMatchObject({ status: "resolved", method: "same_post", availableAtMs: 95,
      identityReadAtMs: 85, identityKnownBeforeReference: true });
  });
  it("ties the flag to the identity read actually used at the decision cutoff", () => {
    const later = identity(a, 98);
    expect(qualify({ decisionAtMs: 100, references: [ref(a, 90)], identities: [identity(a, 80), later] }))
      .toMatchObject({ status: "resolved", identityReadAtMs: 98, identityKnownBeforeReference: false });
    expect(qualify({ decisionAtMs: 90, references: [ref(a, 90)], identities: [identity(a, 80), later] }))
      .toMatchObject({ status: "resolved", identityReadAtMs: 80, identityKnownBeforeReference: true });
  });
});

describe("X3 review fixes: mixed reads, provenance, disambiguation time", () => {
  const wallet = (): AccountRead => ({ kind: "account", owner: "11111111111111111111111111111111", executable: false, data: new Uint8Array(0) });
  it("treats equally recent mint and non-mint reads as contradictory, not as non-mint", () => {
    expect(qualify({ decisionAtMs: 100, references: [ref(a)], identities: [identity(a, 95), identity(a, 95, wallet())] }))
      .toEqual({ status: "unresolved", reason: "identity_unavailable" });
    expect(qualify({ decisionAtMs: 100, references: [ref(a, 90), ref(b, 90)],
      identities: [identity(a, 95), identity(a, 95, wallet()), identity(b, 95)] }))
      .toEqual({ status: "unresolved", reason: "conflicting_references" });
  });
  it("takes method and availability only from references to the resolved mint", () => {
    const b = "11111111111111111111111111111113";
    expect(qualify({ decisionAtMs: 100,
      references: [ref(a, 80, "same_thread"), ref(b, 90, "same_post")],
      identities: [identity(a, 85), identity(b, 90, wallet())] }))
      .toEqual({ status: "resolved", mint: a, method: "same_thread", availableAtMs: 90,
        identityReadAtMs: 85, identityKnownBeforeReference: false });
  });
  it("includes the reads that disambiguated other candidates in availableAtMs", () => {
    expect(qualify({ decisionAtMs: 100, references: [ref(a, 90), ref(b, 90)],
      identities: [identity(a, 80), identity(b, 95, wallet())] }))
      .toEqual({ status: "resolved", mint: a, method: "same_post", availableAtMs: 95,
        identityReadAtMs: 80, identityKnownBeforeReference: true });
  });
  it("uses the latest read as of the cutoff and does not resolve on an older valid read", () => {
    expect(qualify({ decisionAtMs: 100, references: [ref(a)],
      identities: [identity(a, 90), identity(a, 95, { kind: "rejected" })] }))
      .toEqual({ status: "unresolved", reason: "identity_unavailable" });
  });
});
