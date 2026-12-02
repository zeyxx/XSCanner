import { computeReturns, type Candle } from "./returns.js";

const address = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const HORIZON_SEC = 3600;
const VERSION = "cg-pool-ohlcv-descriptive-v1";
export type MarketRequest = {
  mint: string;
  pool: string;
  anchorSec: number;
};
export function buildMarketRequest(q: MarketRequest): string {
  if (!address.test(q.mint) || !address.test(q.pool) ||
      !Number.isSafeInteger(q.anchorSec) || q.anchorSec < 0 || q.anchorSec % 60 !== 0 ||
      !Number.isSafeInteger(q.anchorSec + HORIZON_SEC)) throw new Error("invalid market request");
  const url = new URL("https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/" + q.pool + "/ohlcv/minute");
  url.search = new URLSearchParams({
    aggregate: "1", limit: "60", currency: "usd", token: q.mint,
    before_timestamp: String(q.anchorSec + HORIZON_SEC), include_empty_intervals: "false",
  }).toString();
  return url.href;
}
export type MarketEvidence = {
  request: MarketRequest;
  requestUrl: string;
  rawResponse: unknown;
  requestStartedAtMs: number;
  responseReceivedAtMs: number;
  availableAtMs: number;
};
function object(value:unknown): Record<string,unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string,unknown> : null;
}
/** Strict descriptive outcome for a complete, aligned 60-minute window.
 * Provider request/receipt provenance is supplied, not authenticated here.
 * No synthetic carry-forward, no execution price or PnL.
 */
export function qualifyMarketOutcome(e:MarketEvidence, evaluationAtMs:number) {
  const base={version:VERSION,source:"coingecko-onchain-pool-ohlcv",mint:e.request.mint,pool:e.request.pool};
  const unknown=(reason:string)=>({...base,status:"unavailable" as const,reason,returns:null});
  let expected:string;
  try { expected=buildMarketRequest(e.request); } catch { return unknown("invalid_request"); }
  if(e.requestUrl!==expected) return unknown("request_mismatch");
  const start=e.request.anchorSec, end=start+HORIZON_SEC;
  const {requestStartedAtMs:a,responseReceivedAtMs:b,availableAtMs:c}=e;
  if(![a,b,c,evaluationAtMs,end*1000].every(Number.isSafeInteger) ||
     end*1000>a || a>b || b>c || c>evaluationAtMs) return unknown("outcome_not_available");
  const body=object(e.rawResponse);
  const meta=object(body?.meta);
  const baseToken=object(meta?.base),quoteToken=object(meta?.quote);
  if(typeof baseToken?.address!=="string"||typeof quoteToken?.address!=="string"||
     !address.test(baseToken.address)||!address.test(quoteToken.address)||
     baseToken.address===quoteToken.address||
     ![baseToken.address,quoteToken.address].includes(e.request.mint))
     return unknown("token_mismatch");
  const attributes=object(object(body?.data)?.attributes);
  const raw=attributes?.ohlcv_list;
  if(!Array.isArray(raw)||raw.length!==60) return unknown("incomplete_coverage");
  const bars:Candle[]=[];
  const seen=new Set<number>();
  for(const row of raw){
    if(!Array.isArray(row)||row.length!==6||!row.every(v=>typeof v==="number"&&Number.isFinite(v)))
      return unknown("invalid_candle");
    const [t,o,h,l,close,v]=row as number[];
    if(!Number.isSafeInteger(t)||t%60!==0||t<start||t>=end||seen.has(t)||
       o<=0||h<=0||l<=0||close<=0||v<0||h<Math.max(o,close,l)||l>Math.min(o,close,h))
      return unknown("invalid_candle");
    seen.add(t);bars.push([t,o,h,l,close,v]);
  }
  const returns=computeReturns(bars,start,end);
  if(!returns.complete||returns.entry===null||
     Object.values(returns.atMin).some(x=>x===null||!Number.isFinite(x))||
     !Number.isFinite(returns.peak60Pct)||!Number.isFinite(returns.trough60Pct))
    return unknown("invalid_returns");
  return {...base,status:"observed" as const,windowStartSec:start,windowEndSec:end,
    requestUrl:expected,availableAtMs:c,coverage:"60_contiguous_closed_minutes",
    currency:"usd",priceBasis:"anchor_minute_open_descriptive" as const,returns};
}
