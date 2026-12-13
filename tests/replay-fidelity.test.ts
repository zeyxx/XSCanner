import {describe,it,expect} from "vitest";
import {buildMarketRequest} from "../src/prices/coingecko-observation.js";
import {buildTradeRangeRequest,compareReplay,type Page} from "../src/prices/replay-fidelity.js";
const q={mint:"A".repeat(32),pool:"B".repeat(32),anchorSec:1800};
const quote="C".repeat(32);
const receipt=(url:string)=>({url,status:200,started_at:new Date(5401000).toISOString(),received_at:new Date(5402000).toISOString()});
const candle=(t:number)=>[t,2,3,1,2,20];
const trade=(id:string,t:number,price="2",volume="10")=>({id,type:"trade",attributes:{block_timestamp:new Date(t*1000).toISOString(),from_token_address:q.mint,to_token_address:quote,price_from_in_usd:price,volume_in_usd:volume,is_anomalous:false}});
const bars=()=>({receipt:receipt(buildMarketRequest(q)),body:{meta:{base:{address:q.mint},quote:{address:quote}},data:{attributes:{ohlcv_list:[candle(1740),candle(1800),candle(5400)]}}}});
const page=(rows:unknown[]=[],next:string|null=null,cursor?:string):Page=>({receipt:receipt(buildTradeRangeRequest(q,cursor)),body:{meta:{next_cursor:next},data:rows}});
describe("replay fidelity",()=>{
  it("binds UNIX range and pool",()=>{
    const u=new URL(buildTradeRangeRequest(q,"a+b"));
    expect(u.pathname).toContain(q.pool+"/trades/range");
    expect(u.searchParams.get("from")).toBe("1800");
    expect(u.searchParams.get("to")).toBe("5400");
    expect(u.searchParams.get("cursor")).toBe("a+b");
  });
  it("compares sparse minutes without imputing prices",()=>{
    const r=compareReplay(q,bars(),[page([trade("a",1801,"3"),trade("b",1810,"1")])]);
    expect(r.barsBeforeWindow).toBe(1);expect(r.barsAtOrAfterEnd).toBe(1);
    expect(r.matchedMinutes).toBe(1);expect(r.neitherMinutes).toBe(59);
    expect(r.differences.high.maxAbsPct).toBe(0);
    expect(r.differences.low.maxAbsPct).toBe(0);
    expect(r.differences.volume.maxAbsPct).toBe(0);
    expect(r.executablePnlAvailable).toBe(false);
  });
  it("separates unmatched minutes and excludes the right boundary",()=>{
    const r=compareReplay(q,bars(),[page([trade("a",1861),trade("b",5400)])]);
    expect(r.barsOnlyMinutes).toBe(1);expect(r.tradesOnlyMinutes).toBe(1);
    expect(r.outsideWindowTrades).toBe(1);expect(r.differences.high.medianAbsPct).toBeNull();
  });
  it("counts duplicate ids",()=>{
    const t=trade("a",1801);const r=compareReplay(q,bars(),[page([t,t])]);
    expect(r.duplicateIds).toBe(1);expect(r.validInWindowTrades).toBe(1);
  });
  it("rejects incomplete pagination",()=>expect(()=>compareReplay(q,bars(),[page([],"next")])).toThrow("incomplete pagination"));
  it("rejects wrong cursor",()=>expect(()=>compareReplay(q,bars(),[page([],"next"),page()])).toThrow("receipt mismatch"));
  it("rejects wrong pool receipt",()=>{
    const p=page();p.receipt.url=p.receipt.url.replace(q.pool,"D".repeat(32));
    expect(()=>compareReplay(q,bars(),[p])).toThrow("receipt mismatch");
  });
  it("rejects premature receipt",()=>{
    const p=page();p.receipt.started_at=new Date(5399000).toISOString();
    expect(()=>compareReplay(q,bars(),[p])).toThrow("receipt mismatch");
  });
  it("rejects mismatched token pair",()=>{
    const t=trade("a",1801);t.attributes.to_token_address="D".repeat(32);
    expect(()=>compareReplay(q,bars(),[page([t])])).toThrow("trade token pair mismatch");
  });
  it("rejects duplicate candles",()=>{
    const b=bars();b.body.data.attributes.ohlcv_list.push(candle(1800));
    expect(()=>compareReplay(q,b,[page()])).toThrow("invalid candle");
  });
  it("rejects missing cursor metadata",()=>{
    const p=page();p.body={meta:{},data:[]};
    expect(()=>compareReplay(q,bars(),[p])).toThrow("invalid pagination");
  });
  it("admits a sequential complete cursor chain",()=>{
    const p=page([trade("a",1801)],"next");
    const p2=page([trade("b",1802)],null,"next");
    p2.receipt.started_at=new Date(5403000).toISOString();p2.receipt.received_at=new Date(5404000).toISOString();
    const r=compareReplay(q,bars(),[p,p2]);expect(r.tradePages).toBe(2);expect(r.validInWindowTrades).toBe(2);
  });
});
