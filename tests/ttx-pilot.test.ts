import { describe, expect, it } from "vitest";
import { projectPilotRecord } from "../src/collect/pilot.js";
import { qualifyAttentionObservation, type AttentionInput } from "../src/collect/attention.js";
import { assessP0Replay, type P0ReplayRow } from "../src/experiment/replay.js";
import { summarize } from "../src/collect/summary.js";

const start = Date.parse("2026-12-02T10:00:00Z");
const end = start + 120_000;
const alertAt = end + 5_000;
const receivedAt = alertAt + 1_000;
const requestAt = end + 30_000;
const availableAt = requestAt + 2_000;
const mint = "9zB5wRarXMj86MymwLumSKA1Dx35zPqqKfcZtK1Spump";
const rawAlert = JSON.stringify({
  kind: "curated", id: "synthetic-alert-1", mint, alertedAt: new Date(alertAt).toISOString(),
  symbol: "FIXTURE", model: "synthetic-model", caps: { priceUsd: 0.01 },
  reasons: ["not retained"], links: { twitter: "not retained" },
});

function fixture(count: number | null): AttentionInput {
  const data = new Uint8Array(82); data[45] = 1;
  return {
    mint,
    identity: { mint, readAtMs: requestAt-1_000, account: {
      kind:"account", owner:"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", executable:false, data,
    } },
    counts: count === null ? null : {
      query: mint,
      rawResponse: {
        data: [
          { start: new Date(start).toISOString(), end: new Date(start+60_000).toISOString(), tweet_count: 0 },
          { start: new Date(start+60_000).toISOString(), end: new Date(end).toISOString(), tweet_count: count },
        ],
        meta: { total_tweet_count: count },
      },
      acquisition: { requestStartedAtMs:requestAt,responseReceivedAtMs:requestAt+1_000,
        queryWindowStartMs:start,queryWindowEndMs:end },
      availableAtMs:availableAt,
    },
  };
}

function replayRow(x: AttentionInput, decisionAtMs: number): P0ReplayRow {
  // Synthetic projection only: the source is selected alerts, not a population of candidate decisions.
  return {
    candidateKey:"synthetic-alert-1", mint:x.mint, population:"selected_alert",
    anchorAtMs:alertAt, decisionAtMs,
    xCounts: x.counts === null ? null : {
      rawResponse:x.counts.rawResponse, acquisition:x.counts.acquisition, availableAtMs:x.counts.availableAtMs,
    },
    outcome:null,
  };
}

describe("TTX first selected-alert observation, no real data or I/O", () => {
  it("reuses the subscriber collector and summary without retaining the entire payload", () => {
    const row = projectPilotRecord(rawAlert, new Date(receivedAt));
    expect(row).not.toBeNull();
    expect(row).toMatchObject({deliveryMs:1000,message:{id:"synthetic-alert-1",mint}});
    expect(row).not.toHaveProperty("message.reasons");
    expect(row).not.toHaveProperty("message.links");
    expect(summarize([row!])).toMatchObject({records:1,parseErrors:0,tokens:[{mint,calls:1}]});
  });
  it("rejects lookahead at the original alert even when the counted minute predates it", () => {
    const x = fixture(3);
    expect(qualifyAttentionObservation(x)).toMatchObject({status:"observed",totalMentions:3,availableAtMs:availableAt});
    expect(assessP0Replay([replayRow(x,alertAt)])).toMatchObject({
      selectedAlertMoments:1,candidateDecisionMoments:0,pointInTimeX:0,notAdmissibleX:1,
      ablationReady:false,executablePnlAvailable:false,
      decisions:[{reason:"feature_after_decision",mentions:null}],
    });
  });
  it("permits only a later declared observation instant, not a reconstruction of the original decision", () => {
    const x = fixture(3);
    const summary = assessP0Replay([replayRow(x,availableAt)]);
    expect(summary).toMatchObject({selectedAlertMoments:1,pointInTimeX:1,measuredNonzeroX:1,
      ablationReady:false,executablePnlAvailable:false,decisions:[{mentions:3}]});
  });
  it("keeps measured zero distinct from no data", () => {
    const zero = fixture(0), absent = fixture(null);
    const results = assessP0Replay([replayRow(zero,availableAt),
      {...replayRow(absent,availableAt),candidateKey:"synthetic-alert-2"}]);
    expect(results).toMatchObject({totalInputMoments:2,selectedAlertMoments:2,
      pointInTimeX:1,measuredZeroX:1,missingX:1,decisions:[{mentions:0},{mentions:null}]});
  });
});
