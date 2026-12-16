import {readCapturedResponse} from "../src/experiment/raw-response.js";
import {parseGetXApiPage,summarizeGetXApiPage} from "../src/adapters/getxapi.js";
import {parseXCountsPage,summarizeXCountsBeforeCutoff} from "../src/adapters/x-counts.js";

const [dir,name,cutoff]=process.argv.slice(2);
if(process.argv.length!==5||!dir||!name||!cutoff)
  throw new Error("usage: npm run replay:x -- <evidence-directory> <response-name> <cutoff-ISO>");
const t=Date.parse(cutoff);
if(!Number.isFinite(t))throw new Error("invalid cutoff");
const {receipt,body}=readCapturedResponse(dir,name);
const u=new URL(receipt.url);
let provider:string,summary:unknown;
if(u.hostname==="api.getxapi.com"&&u.pathname==="/twitter/tweet/advanced_search"){
  provider="getxapi";
  summary=summarizeGetXApiPage(parseGetXApiPage(body),t);
}else if(u.hostname==="api.x.com"&&u.pathname==="/2/tweets/counts/recent"){
  provider="official-x-counts";
  summary=summarizeXCountsBeforeCutoff(parseXCountsPage(body),t);
}else throw new Error("unsupported response source for this replay");
console.log(JSON.stringify({provider,summary,cutoff:new Date(t).toISOString(),
  evidence:{name,sha256:receipt.sha256,receivedAt:receipt.receivedAt},
  networkRequests:0,interpretation:"descriptive; post creation cutoff is not historical availability"},null,2));
