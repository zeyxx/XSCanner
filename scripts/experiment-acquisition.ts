/** Synthetic policy comparison only: no network, credentials, invoices or real
 * market observations. Fixed-size population and equal enrichment-unit cost.
 * The hidden diagnostic is a constructed recurring-trace fixture, not a label
 * of manipulation or profitability. No production admission policy is implied.
 */
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
import { deriveMentionDynamics } from "../src/metrics/mention-dynamics.js";
import { analyzeAuthorSample, type ObservedPost } from "../src/metrics/author-coordination.js";
import type { AttentionInput } from "../src/collect/attention.js";

const N=60, K=12, HOT=20, SEEDS=100;
const t0=Date.parse("2026-12-01T10:00:00Z");
const end=t0+61*60000, asOf=end+32000;
const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const mint=(i:number)=>"A".repeat(30)+alphabet[Math.floor(i/58)]!+alphabet[i%58]!;
const anchorMint=mint(120);
const data=new Uint8Array(82);data[45]=1;
type Candidate={id:number;mint:string;velocity:number|null};
function candidate(id:number):Candidate{
 const m=mint(id);
 const values=id<HOT?[...Array(60).fill(1),20]:Array(61).fill(1);
 const input:AttentionInput={
   mint:m,identity:{mint:m,readAtMs:end+15000,account:{
     kind:"account",owner:"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",executable:false,data,
   }},
   counts:id>=50?null:{
     query:m,rawResponse:{data:values.map((tweet_count,i)=>({
       start:new Date(t0+i*60000).toISOString(),end:new Date(t0+(i+1)*60000).toISOString(),tweet_count,
     })),meta:{total_tweet_count:values.reduce((a,b)=>a+b,0)}},
     acquisition:{requestStartedAtMs:end+30000,responseReceivedAtMs:end+31000,queryWindowStartMs:t0,queryWindowEndMs:end},
     availableAtMs:asOf,
   },
 };
 const r=deriveMentionDynamics(input,asOf);
 return {id,mint:m,velocity:r.status==="computed"?r.ewma.velocity:null};
}
const population=Array.from({length:N},(_,i)=>candidate(i));
assert.equal(population.filter(c=>c.velocity===null).length,10);
assert(population[0]!.velocity!>population[HOT]!.velocity!);
const rank=(seed:number,id:number,lane:string)=>createHash("sha256").update(JSON.stringify([seed,lane,id])).digest("hex");
function lottery(rows:readonly Candidate[],seed:number,lane:string){
 return [...rows].sort((a,b)=>rank(seed,a.id,lane).localeCompare(rank(seed,b.id,lane))||a.id-b.id);
}
function choose(rows:readonly Candidate[],seed:number,explore:number){
 assert(Number.isInteger(explore)&&explore>=0&&explore<=K);
 const exploit=K-explore;
 // Missing dynamics remain eligible for exploration; do not pretend they are zero.
 const known=lottery(rows.filter(c=>c.velocity!==null),seed,"tie").sort((a,b)=>b.velocity!-a.velocity!);
 const leaders=known.slice(0,exploit);
 const chosen=new Set(leaders.map(c=>c.id));
 const rest=rows.filter(c=>!chosen.has(c.id));
 const sample=lottery(rest,seed,"explore").slice(0,K-leaders.length);
 const picks=[...leaders,...sample];
 assert.equal(picks.length,K);assert.equal(new Set(picks.map(c=>c.id)).size,K);
 return {picks,exploit:leaders.length,exploration:sample.length};
}
type Regime="positive"|"neutral"|"inverse";
function truth(id:number,regime:Regime){
 // Fixed labels independent of seed. Same count of positives in all regimes.
 if(regime==="positive") return id<12 || (id>=50&&id<54);
 if(regime==="neutral") return id<5 || (id>=20&&id<27) || (id>=50&&id<54);
 return id<2 || (id>=20&&id<30) || (id>=50&&id<54);
}
function diagnose(c:Candidate,regime:Regime){
 const positive=truth(c.id,regime);
 const posts:ObservedPost[]=[];
 // Construct sample-only evidence with distinct post IDs per mint and account.
 // This is a separate, controlled diagnostic, not a full count-provider response.
 for(let i=0;i<2;i++) for(let j=0;j<2;j++){
   const m=j===0?c.mint:anchorMint;
   posts.push({id:`p${c.id}-${i}-${j}`,authorId:`a${c.id}-${i}`,mint:m,
     text:(positive||i===0?"Repeated synthetic text about the address":"Different independent fixture wording for address")+" "+m,
     createdAtMs:t0+j*300000+i*60000,availableAtMs:asOf});
 }
 const r=analyzeAuthorSample({source:"synthetic-fixture",windowStartMs:t0,windowEndMs:end,asOfMs:asOf,posts});
 assert(r.status==="computed");
 const token=r.tokens.find(t=>t.mint===c.mint)!;
 const diagnostic=token.heuristicGroupCount<token.observedAuthors;
 assert.equal(diagnostic,positive);
 return diagnostic;
}
const results=[];
for(const regime of ["positive","neutral","inverse"] as const){
 const all=population.filter(c=>diagnose(c,regime)).length;
 assert.equal(all,16);
 for(const explore of [12,3,6,0]){
   let positives=0,unknown=0,knownCold=0;
   let min=K,max=0;
   const included=new Set<number>();
   for(let seed=0;seed<SEEDS;seed++){
     const {picks}=choose(population,seed,explore);
     const found=picks.filter(c=>diagnose(c,regime)).length;
     positives+=found;min=Math.min(min,found);max=Math.max(max,found);
     unknown+=picks.filter(c=>c.velocity===null).length;
     knownCold+=picks.filter(c=>c.id>=HOT&&c.velocity!==null).length;
     for(const c of picks)included.add(c.id);
   }
   results.push({regime,explore,requestsPerRep:K,meanDiagnostics:positives/SEEDS,
     meanMissingCounts:unknown/SEEDS,meanKnownCold:knownCold/SEEDS,
     meanRecall:positives/(SEEDS*all),min,max,distinctEverSelected:included.size});
 }
}
console.log(JSON.stringify({version:"acquisition-comparison-synthetic-v1",population:N,
 countAvailability:{hot:HOT,knownCold:30,unavailable:10},seeds:SEEDS,
 perRepEnrichmentUnits:K,positiveFixturesPerRegime:16,actualProviderRequests:0,results},null,2));
