import { describe, expect, it } from "vitest";
import { canWritePilotLine, PILOT_LIMITS, pilotMode, projectPilotRecord } from "../src/collect/pilot.js";

const now = new Date("2026-12-02T10:00:05Z");
const msg = {kind:"curated",id:"a1",mint:"9zB5wRarXMj86MymwLumSKA1Dx35zPqqKfcZtK1Spump",
  alertedAt:"2026-12-02T10:00:00Z",symbol:"TEST",model:"m1",caps:{priceUsd:0.01},
  reasons:["not retained"],links:{twitter:"not retained"},wallets:["not retained"]};
describe("bounded Model Alert pilot", () => {
  it("defaults to no execution and requires explicit rights attestation", () => {
    expect(pilotMode([])).toBe("dry_run");
    expect(pilotMode(["--dry-run"])).toBe("dry_run");
    expect(pilotMode(["--execute","--rights-confirmed"])).toBe("execute");
    for(const flags of [["--execute"],["--rights-confirmed"],["--execute","--execute"],["--unknown"]])
      expect(() => pilotMode(flags)).toThrow();
  });
  it("retains only the minimum fields compatible with existing summaries", () => {
    expect(projectPilotRecord(JSON.stringify(msg),now)).toEqual({
      receivedAt:now.toISOString(),deliveryMs:5000,
      message:{kind:"curated",id:msg.id,mint:msg.mint,alertedAt:msg.alertedAt,
        symbol:"TEST",model:"m1",caps:{priceUsd:0.01}},
    });
  });
  it("rejects malformed, non-alert and future-dated input", () => {
    for(const raw of ["bad","null",JSON.stringify({...msg,kind:"match"}),JSON.stringify({...msg,mint:"wallet?"}),
      JSON.stringify({...msg,alertedAt:"2026-12-02T10:01:00Z"})])
      expect(projectPilotRecord(raw,now)).toBeNull();
  });
  it("bounds admitted records and encoded bytes before writing", () => {
    expect(canWritePilotLine(49,PILOT_LIMITS.bytes-10,10)).toBe(true);
    expect(canWritePilotLine(50,0,1)).toBe(false);
    expect(canWritePilotLine(0,PILOT_LIMITS.bytes-10,11)).toBe(false);
    expect(canWritePilotLine(0,0,-1)).toBe(false);
  });
});
