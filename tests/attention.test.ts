import { describe, expect, it } from "vitest";
import { qualifyAttentionObservation, type AttentionInput } from "../src/collect/attention.js";

const start = Date.parse("2026-12-01T10:00:00Z");
const end = start + 120_000;
const mint = "9zB5wRarXMj86MymwLumSKA1Dx35zPqqKfcZtK1Spump";
const rows = [
  { start: new Date(start).toISOString(), end: new Date(start+60_000).toISOString(), tweet_count: 0 },
  { start: new Date(start+60_000).toISOString(), end: new Date(end).toISOString(), tweet_count: 3 },
];
function input(): AttentionInput {
  const data = new Uint8Array(82); data[45] = 1;
  return {
    mint,
    identity: { mint, readAtMs: end+15_000, account: {
      kind: "account", owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", executable: false, data,
    } },
    counts: {
      query: mint, rawResponse: { data: [...rows].reverse(), meta: { total_tweet_count: 3 } },
      acquisition: { requestStartedAtMs: end+30_000, responseReceivedAtMs: end+31_000,
        queryWindowStartMs: start, queryWindowEndMs: end },
      availableAtMs: end+32_000,
    },
  };
}
describe("canonical standalone counts observation (synthetic only)", () => {
  it("preserves source, attribution, times and normalized bins reproducibly", () => {
    const x = input();
    const o = qualifyAttentionObservation(x);
    expect(o).toMatchObject({ schemaVersion: "attention-counts-v1", source: "x-api-v2-recent-counts",
      attribution: "exact-mint-address-query", mint, status: "observed", totalMentions: 3,
      identityReadAtMs: end+15_000, requestStartedAtMs: end+30_000, responseReceivedAtMs: end+31_000,
      availableAtMs: end+32_000, windowStartMs: start, windowEndMs: end,
      bins: [{ startMs: start, tweetCount: 0 }, { startMs: start+60_000, tweetCount: 3 }] });
    expect(JSON.stringify(qualifyAttentionObservation(x))).toBe(JSON.stringify(o));
    expect(o).not.toHaveProperty("effective_voices");
    expect(o).not.toHaveProperty("score");
  });
  it("distinguishes measured zero from unavailable observations", () => {
    const x = input();
    x.counts!.rawResponse = { data: rows.map(r => ({...r,tweet_count:0})), meta: { total_tweet_count: 0 } };
    expect(qualifyAttentionObservation(x)).toMatchObject({ status: "observed", totalMentions: 0 });
    x.counts = null;
    expect(qualifyAttentionObservation(x)).toMatchObject({status:"unavailable", totalMentions:null});
  });
  it("rejects account evidence for another mint or absent read", () => {
    const x = input();
    x.identity!.mint = "other";
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"identity_unavailable"});
    x.identity!.mint = mint; x.identity!.account = {kind:"absent"};
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"identity_unavailable"});
  });
  it("rejects a structurally invalid account", () => {
    const x = input();
    x.identity!.account = {kind:"account", owner:"11111111111111111111111111111111", executable:false,data:new Uint8Array()};
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"not_a_mint",totalMentions:null});
  });
  it("rejects another search query", () => {
    const x = input(); x.counts!.query = "symbol";
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"query_mismatch"});
  });
  it("requires identity to be available before acquisition and delivery after response", () => {
    const x = input(); x.identity!.readAtMs = end+31_000;
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"invalid_acquisition"});
    x.identity!.readAtMs = end+15_000; x.counts!.availableAtMs = end+30_000;
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"invalid_acquisition"});
  });
  it("rejects absent timestamps and open query window at request time", () => {
    const x = input(); x.counts!.availableAtMs = null;
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"invalid_acquisition"});
    x.counts!.availableAtMs = end+32_000;
    x.counts!.acquisition.queryWindowEndMs = end+30_001;
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"invalid_acquisition"});
  });
  it("rejects requests beyond the recent-counts horizon", () => {
    const x = input(); x.counts!.acquisition.queryWindowStartMs = start-7*86400_000;
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"window_out_of_scope"});
  });
  it("rejects incomplete coverage even on a complete page", () => {
    const x = input(); x.counts!.rawResponse = {data:[rows[1]],meta:{total_tweet_count:3}};
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"incomplete_window_coverage",totalMentions:null});
  });
  it("rejects pagination and inconsistent totals", () => {
    const x = input();
    x.counts!.rawResponse = {data:rows,meta:{total_tweet_count:3,pagination_token:"more"}};
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"pagination_incomplete"});
    x.counts!.rawResponse = {data:rows,meta:{total_tweet_count:4}};
    expect(qualifyAttentionObservation(x)).toMatchObject({reason:"invalid_counts"});
  });
});
