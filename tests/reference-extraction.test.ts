import { describe, expect, it } from "vitest";
import { containsName, containsTicker, extractMintCandidates } from "../src/collect/reference-extraction.js";

// Real-looking addresses only as syntax fixtures; no claim about live accounts.
const MINT = "EUypfCsHHLSLgAseAfBZuP3bV1aiR4CQFvnpivQEGvAu";

describe("X3 text reference extraction (pure, offline)", () => {
  it("finds a canonical mint address inside post text", () => {
    expect(extractMintCandidates(`aping ${MINT} now`)).toEqual([MINT]);
    expect(extractMintCandidates(`same twice ${MINT} ${MINT}`)).toEqual([MINT]);
  });

  it("ignores short runs, invalid keys and runs glued to longer base58 text", () => {
    expect(extractMintCandidates("ticker only $TOMMIE")).toEqual([]);
    expect(extractMintCandidates("0".repeat(44))).toEqual([]);
    expect(extractMintCandidates(`x${MINT}`)).toEqual([]);
    expect(extractMintCandidates(`${MINT}x`)).toEqual([]);
  });

  it("matches tickers standalone, case-insensitive, with or without dollar sign", () => {
    expect(containsTicker("Its maxing, not maxxing.", "maxing")).toBe(true);
    expect(containsTicker("$45,622.98 #Bitcoin", "BITCAT")).toBe(false);
    expect(containsTicker("$45,622.98 #Bitcoin", "Bitcoin")).toBe(true);
    expect(containsTicker("casino $MOON today", "MOON")).toBe(true);
    expect(containsTicker("moonlight", "MOON")).toBe(false);
    expect(containsTicker("x", "x")).toBe(false);
  });

  it("matches names as whole words and requires at least four characters", () => {
    expect(containsName("people are calling it ' the punch cat'", "Punch Cat")).toBe(true);
    expect(containsName('an entirely new species: "Sorex miipuvuchi"', "Sorex miipuvuchi")).toBe(true);
    expect(containsName("maxing", "Punch Cat")).toBe(false);
    expect(containsName("cat", "cat")).toBe(false);
  });
});
