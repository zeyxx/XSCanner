import { buildMarketRequest, type MarketRequest } from "./coingecko-observation.js";

type Receipt = {url: string; started_at: string; received_at: string; status: number};
export type Page = {receipt: Receipt; body: unknown};
function obj(x:unknown): Record<string,unknown> {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("invalid object");
  return x as Record<string,unknown>;
}
function list(x:unknown): unknown[] {
  if (!Array.isArray(x)) throw new Error("invalid list");
  return x;
}
function numeric(x:unknown):number {
  if (typeof x !== "number" && (typeof x !== "string" || !x.trim())) throw new Error("invalid numeric field");
  const n=Number(x);
  if (!Number.isFinite(n)) throw new Error("nonfinite numeric field");
  return n;
}
export function buildTradeRangeRequest(q:MarketRequest,cursor?:string):string {
  buildMarketRequest(q);
  const u=new URL("https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/"+q.pool+"/trades/range");
  u.search=new URLSearchParams({from:String(q.anchorSec),to:String(q.anchorSec+3600),per_page:"300"}).toString();
  if(cursor) u.searchParams.set("cursor",cursor);
  return u.href;
}
function verifyReceipt(p:Page,url:string,end:number,notBefore=end*1000):number {
  const a=Date.parse(p.receipt.started_at),b=Date.parse(p.receipt.received_at);
  if(p.receipt.url!==url || p.receipt.status!==200 || !Number.isFinite(a) || !Number.isFinite(b) || a<notBefore || b<a) throw new Error("receipt mismatch");
  return b;
}
const delta=(x:number,y:number)=>100*(x/y-1);
function median(xs:number[]):number|null {
  if(!xs.length)return null;
  const a=[...xs].sort((x,y)=>x-y),i=Math.floor(a.length/2);
  return a.length%2?a[i]:(a[i-1]+a[i])/2;
}
/** Descriptive provider-to-provider comparison. Receipts are supplied local evidence,
 * not authenticated attestations. No forward fill, execution prices or predictive claims. */
export function compareReplay(q:MarketRequest,ohlcv:Page,pages:Page[]) {
  const end=q.anchorSec+3600,start=q.anchorSec;
  verifyReceipt(ohlcv,buildMarketRequest(q),end);
  const ob=obj(ohlcv.body),meta=obj(ob.meta);
  const base=obj(meta.base).address,quote=obj(meta.quote).address;
  if(typeof base!=="string"||typeof quote!=="string"||base===quote||![base,quote].includes(q.mint)) throw new Error("token mismatch");
  const candles=list(obj(obj(ob.data).attributes).ohlcv_list);
  const bars=new Map<number,number[]>(),all=new Set<number>();
  let before=0,after=0;
  for(const item of candles){
    const row=list(item);
    if(row.length!==6||!row.every(v=>typeof v==="number"&&Number.isFinite(v)))throw new Error("invalid candle");
    const [t,o,h,l,c,v]=row as number[];
    if(!Number.isSafeInteger(t)||t%60||all.has(t)||Math.min(o,h,l,c)<=0||h<Math.max(o,l,c)||l>Math.min(o,h,c)||v<0)throw new Error("invalid candle");
    all.add(t);
    if(t<start)before++;else if(t>=end)after++;else bars.set(t,[o,h,l,c,v]);
  }
  if(!pages.length||pages.length>16)throw new Error("invalid page count");
  let cursor:string|undefined,done=false,previous=end*1000;
  const cursors=new Set<string>(),ids=new Set<string>(),trades=new Map<number,{p:number;v:number}[]>();
  let duplicates=0,outside=0,anomalous=0;
  for(const page of pages){
    if(done)throw new Error("extra page after completion");
    previous=verifyReceipt(page,buildTradeRangeRequest(q,cursor),end,previous);
    const body=obj(page.body),next=obj(body.meta).next_cursor;
    for(const entry of list(body.data)){
      const r=obj(entry),a=obj(r.attributes);
      if(typeof r.id!=="string"||!r.id||r.type!=="trade")throw new Error("invalid trade identity");
      if(ids.has(r.id)){duplicates++;continue;}ids.add(r.id);
      if(typeof a.block_timestamp!=="string")throw new Error("invalid trade time");
      const t=Date.parse(a.block_timestamp)/1000;
      if(!Number.isFinite(t))throw new Error("invalid trade time");
      if(t<start||t>=end){outside++;continue;}
      if(a.is_anomalous===true)anomalous++;
      if(typeof a.is_anomalous!=="boolean")throw new Error("unknown anomaly status");
      const from=a.from_token_address,to=a.to_token_address;
      if(!((from===base&&to===quote)||(from===quote&&to===base)))throw new Error("trade token pair mismatch");
      const p=numeric(from===q.mint?a.price_from_in_usd:a.price_to_in_usd),v=numeric(a.volume_in_usd);
      if(p<=0||v<0)throw new Error("invalid trade values");
      const minute=Math.floor(t/60)*60;
      const bucket=trades.get(minute)??[];bucket.push({p,v});trades.set(minute,bucket);
    }
    if(next===null){done=true;continue;}
    if(typeof next!=="string"||!next||cursors.has(next))throw new Error("invalid pagination");
    cursors.add(next);cursor=next;
  }
  if(!done)throw new Error("incomplete pagination");
  const minutes=Array.from({length:60},(_,i)=>{
    const t=start+60*i,b=bars.get(t),ts=trades.get(t)??[];
    const extrema=ts.length?{high:Math.max(...ts.map(x=>x.p)),low:Math.min(...ts.map(x=>x.p)),volume:ts.reduce((a,x)=>a+x.v,0)}:null;
    const differences=b&&extrema?{high:delta(extrema.high,b[1]),low:delta(extrema.low,b[2]),volume:b[4]>0?delta(extrema.volume,b[4]):null}:null;
    return {minute:t,barPresent:!!b,tradeCount:ts.length,differences};
  });
  const compared=minutes.flatMap(m=>m.differences?[m.differences]:[]);
  const summarize=(k:"high"|"low"|"volume")=>{
    const v=compared.flatMap(d=>d[k]===null?[]:[Math.abs(d[k])]);
    return {n:v.length,medianAbsPct:median(v),maxAbsPct:v.length?Math.max(...v):null,abovePoint01Pct:v.filter(x=>x>0.01).length};
  };
  return {version:"replay-fidelity-v0.2",request:q,windowEndSec:end,
    evidence:"provider_response_comparison",paginationComplete:true,
    tradePages:pages.length,uniqueTradeIds:ids.size,duplicateIds:duplicates,outsideWindowTrades:outside,flaggedAnomalousTrades:anomalous,
    validInWindowTrades:minutes.reduce((n,m)=>n+m.tradeCount,0),
    barsReturned:candles.length,barsBeforeWindow:before,barsAtOrAfterEnd:after,barsInWindow:bars.size,
    minutesWithTrades:trades.size,matchedMinutes:compared.length,
    barsOnlyMinutes:minutes.filter(m=>m.barPresent&&!m.tradeCount).length,
    tradesOnlyMinutes:minutes.filter(m=>!m.barPresent&&m.tradeCount).length,
    neitherMinutes:minutes.filter(m=>!m.barPresent&&!m.tradeCount).length,
    differences:{high:summarize("high"),low:summarize("low"),volume:summarize("volume")},
    executablePnlAvailable:false,ablationReady:false,minutes};
}
