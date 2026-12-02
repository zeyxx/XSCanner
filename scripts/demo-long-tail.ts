/** Offline synthetic demonstration. Never connects to a provider. */
import { strict as assert } from "node:assert";
import { deriveMentionDynamics } from "../src/metrics/mention-dynamics.js";
import { analyzeAuthorSample } from "../src/metrics/author-coordination.js";
import { qualifyMarketOutcome, buildMarketRequest } from "../src/prices/coingecko-observation.js";
import { projectPilotRecord } from "../src/collect/pilot.js";
import type { AttentionInput } from "../src/collect/attention.js";
const mint="A".repeat(32), other="B".repeat(32), pool="C".repeat(32);
const t0=Date.parse("2026-12-01T10:00:00Z"), end=t0+61*60000;
const alertAt=end+5000, receivedAt=alertAt+1000, available=end+32000;
const anchor=Math.ceil(available/60000)*60;
const values=[...Array(60).fill(1),20];
const data=new Uint8Array(82);data[45]=1;
const attention:AttentionInput={mint,identity:{mint,readAtMs:end+15000,
 account:{kind:"account",owner:"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",executable:false,data}},
 counts:{query:mint,rawResponse:{data:values.map((tweet_count,i)=>({
 start:new Date(t0+i*60000).toISOString(),end:new Date(t0+(i+1)*60000).toISOString(),tweet_count})),meta:{total_tweet_count:80}},
 acquisition:{requestStartedAtMs:end+30000,responseReceivedAtMs:end+31000,queryWindowStartMs:t0,queryWindowEndMs:end},availableAtMs:available}};
const alert=projectPilotRecord(JSON.stringify({kind:"curated",id:"fixture-alert",mint,alertedAt:new Date(alertAt).toISOString(),symbol:"FIXTURE",model:"fixture-model",caps:{priceUsd:100}}),new Date(receivedAt));
assert(alert);
const atAlert=deriveMentionDynamics(attention,alertAt);
assert(atAlert.status==="unavailable");
const dynamics=deriveMentionDynamics(attention,available);
assert(dynamics.status==="computed");
const authors=analyzeAuthorSample({source:"synthetic-fixture",windowStartMs:t0,windowEndMs:end,asOfMs:available,posts:
 ["a","b"].flatMap((authorId,i)=>[mint,other].map((m,j)=>({id:authorId+"-"+j,authorId,mint:m,
 text:"Repeated fixture message regarding "+m,createdAtMs:t0+j*300000+i*60000,availableAtMs:available})))});
assert(authors.status==="computed");
const request={mint,pool,anchorSec:anchor};
const evaluated=(anchor+3600)*1000+3000;
const market=qualifyMarketOutcome({request,requestUrl:buildMarketRequest(request),
 requestStartedAtMs:evaluated-2000,responseReceivedAtMs:evaluated-1000,availableAtMs:evaluated,
 rawResponse:{meta:{base:{address:mint},quote:{address:other}},
 data:{attributes:{ohlcv_list:Array.from({length:60},(_,i)=>[anchor+i*60,100+i,101+i,100+i,101+i,10])}}}},evaluated);
assert(market.status==="observed");
assert(anchor*1000>=available);
console.log(JSON.stringify({schemaVersion:"long-tail-demo-v1",evidence:"synthetic_only",
 actualProviderRequests:0, population:"selected_alert_fixture", alert,
 atOriginalAlert:atAlert, social:{dynamics,authors}, laterObservationAnchorSec:anchor,
 retrospectiveMarketOutcome:market, ablationReady:false,executablePnlAvailable:false},null,2));
