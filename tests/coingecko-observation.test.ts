import {describe,it,expect} from "vitest";
import {buildMarketRequest,qualifyMarketOutcome,type MarketEvidence} from "../src/prices/coingecko-observation.js";
const mint="9zB5wRarXMj86MymwLumSKA1Dx35zPqqKfcZtK1Spump";
const quote="EPjFWdd5AufqSSqeM2x5g8EF4t5hs6kM7uPK6e2D7R";
const pool="A".repeat(32);
const start=Date.parse("2026-12-01T10:00:00Z")/1000;
const done=(start+3600)*1000+3000;
function fixture():MarketEvidence {
 const request={mint,pool,anchorSec:start};
 return {request,requestUrl:buildMarketRequest(request),requestStartedAtMs:done-2000,
   responseReceivedAtMs:done-1000,availableAtMs:done,
   rawResponse:{meta:{base:{address:quote},quote:{address:mint}},
     data:{attributes:{ohlcv_list:Array.from({length:60},(_,i)=>[start+i*60,100+i,101+i,100+i,101+i,10]).reverse()}}}};
}
function rows(e:MarketEvidence){return (e.rawResponse as {data:{attributes:{ohlcv_list:number[][]}}}).data.attributes.ohlcv_list;}
describe("CoinGecko aligned descriptive market evidence",()=>{
 it("binds the requested token, network, pool, currency and minute resolution",()=>{
   const u=new URL(fixture().requestUrl);
   expect(u.pathname).toBe("/api/v3/onchain/networks/solana/pools/"+pool+"/ohlcv/minute");
   expect(u.searchParams.get("token")).toBe(mint);expect(u.searchParams.get("currency")).toBe("usd");
   expect(u.searchParams.get("include_empty_intervals")).toBe("false");
   expect(u.searchParams.get("before_timestamp")).toBe(String(start+3600));
 });
 it("reuses descriptive returns for 60 closed minutes including quote-side token",()=>{
   expect(qualifyMarketOutcome(fixture(),done)).toMatchObject({status:"observed",
     coverage:"60_contiguous_closed_minutes",returns:{entry:100,atMin:{"5":5,"15":15,"60":60},complete:true}});
 });
 it("rejects a gap and a duplicate",()=>{
   const e=fixture();rows(e).pop();
   expect(qualifyMarketOutcome(e,done)).toMatchObject({reason:"incomplete_coverage"});
   const f=fixture();rows(f)[0]=rows(f)[1]!;
   expect(qualifyMarketOutcome(f,done)).toMatchObject({reason:"invalid_candle"});
 });
 it("rejects impossible OHLC, nonfinite values and open future bars",()=>{
   const e=fixture();rows(e)[0]![2]=0;
   expect(qualifyMarketOutcome(e,done)).toMatchObject({reason:"invalid_candle"});
   const f=fixture();rows(f)[0]![5]=Infinity;
   expect(qualifyMarketOutcome(f,done)).toMatchObject({reason:"invalid_candle"});
   const g=fixture();rows(g)[0]![0]=start+3600;
   expect(qualifyMarketOutcome(g,done)).toMatchObject({reason:"invalid_candle"});
 });
 it("refuses a different query, token and cutoff before evidence availability",()=>{
   const e=fixture();e.requestUrl=e.requestUrl.replace("currency=usd","currency=token");
   expect(qualifyMarketOutcome(e,done)).toMatchObject({reason:"request_mismatch"});
   const f=fixture();(f.rawResponse as {meta:{quote:{address:string}}}).meta.quote.address="B".repeat(32);
   expect(qualifyMarketOutcome(f,done)).toMatchObject({reason:"token_mismatch"});
   expect(qualifyMarketOutcome(fixture(),done-1)).toMatchObject({reason:"outcome_not_available"});
 });
});
