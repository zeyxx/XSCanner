import {execFileSync} from "node:child_process";
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {buildMarketRequest,type MarketRequest} from "../src/prices/coingecko-observation.js";
import {buildTradeRangeRequest,compareReplay,type Page} from "../src/prices/replay-fidelity.js";

export const MAX_REQUESTS=4;
type Fetcher=typeof fetch;
/** One closed hour, explicit invocation, no discovery/retry/trading. Raw evidence stays local. */
export async function acquireReplay(q:MarketRequest,dir:string,key:string,fetcher:Fetcher=fetch) {
  const marketUrl=buildMarketRequest(q);
  if(q.anchorSec+3600>Math.floor(Date.now()/1000))throw new Error("window not closed");
  if(!key.trim())throw new Error("missing credential");
  const save=(name:string,value:unknown)=>writeFileSync(join(dir,name+".json"),JSON.stringify(value,null,2)+"\n",{mode:0o600,flag:"wx"});
  let attempted=0;
  save("selection",{mint:q.mint,pool:q.pool,start_sec:q.anchorSec,end_sec:q.anchorSec+3600,selection:"explicit caller-supplied pool/window; public-market comparison"});
  const request=async(name:string,url:string):Promise<Page>=>{
    if(attempted>=MAX_REQUESTS)throw new Error("request budget exhausted");
    attempted++;
    const started_at=new Date().toISOString();
    let status=0,body:unknown,received_at:string;
    // Record attempts before network I/O; no key or request headers in evidence.
    save(name+".attempt",{url,started_at});
    try{
      const response=await fetcher(url,{headers:{"x-cg-pro-api-key":key,accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
      status=response.status;
      if(status!==200)throw new Error("provider HTTP "+status);
      const raw=await response.text();
      if(raw.length>4_000_000)throw new Error("response too large");
      body=JSON.parse(raw);
    } catch {
      save(name+".receipt",{url,started_at,received_at:new Date().toISOString(),status});
      throw new Error("provider request failed (status "+status+")");
    }
    received_at=new Date().toISOString();
    const receipt={url,started_at,received_at,status};
    save(name+".receipt",receipt);save(name,body);
    return {receipt,body};
  };
  try{
    const bars=await request("ohlcv",marketUrl);
    const pages:Page[]=[];let cursor:string|undefined;
    const seen=new Set<string>();
    for(let i=0;i<MAX_REQUESTS-1;i++){
      const p=await request("range-unix-"+String(i).padStart(2,"0"),buildTradeRangeRequest(q,cursor));
      pages.push(p);
      const next=(p.body as {meta?:{next_cursor?:unknown}})?.meta?.next_cursor;
      if(next===null){
        const result=compareReplay(q,bars,pages);
        save("comparison",result);save("acquisition",{status:"complete",attempted,maxRequests:MAX_REQUESTS});
        return {attempted,result};
      }
      if(typeof next!=="string"||!next||seen.has(next))throw new Error("invalid pagination");
      seen.add(next);cursor=next;
    }
    throw new Error("pagination exceeds request budget");
  }catch(e){
    save("acquisition",{status:"unavailable",attempted,maxRequests:MAX_REQUESTS,reason:e instanceof Error?e.message:"unknown error"});
    throw e;
  }
}
async function main(){
  if(process.argv.length!==4||process.argv[2]!=="--live")throw new Error("usage: acquire-replay.ts --live <selection.json>");
  const s=JSON.parse(readFileSync(process.argv[3],"utf8"));
  const q={mint:s.mint,pool:s.pool,anchorSec:s.start_sec};
  buildMarketRequest(q);
  if(q.anchorSec+3600>Math.floor(Date.now()/1000))throw new Error("window not closed");
  let key:string;
  try{key=execFileSync("secret-tool",["lookup","service","coingecko","project","xscanner"],{encoding:"utf8",stdio:["ignore","pipe","ignore"],timeout:5000}).trim();}
  catch{throw new Error("credential unavailable in local keyring");}
  if(!key)throw new Error("credential unavailable in local keyring");
  const root=join(homedir(),".config","xscanner");mkdirSync(root,{recursive:true,mode:0o700});
  const dir=mkdtempSync(join(root,"xscanner-replay-v03-"));
  console.log("Evidence:",dir);
  const {attempted,result}=await acquireReplay(q,dir,key);
  console.log(JSON.stringify({attempted,matchedMinutes:result.matchedMinutes,trades:result.validInWindowTrades,tradePages:result.tradePages,neitherMinutes:result.neitherMinutes,differences:result.differences,executablePnlAvailable:false,ablationReady:false}));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e instanceof Error?e.message:"acquisition failed");process.exitCode=1;});
