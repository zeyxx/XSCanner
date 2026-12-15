import {readFileSync,readdirSync,existsSync} from "node:fs";
import {join} from "node:path";
import {readCapturedResponse} from "../src/experiment/raw-response.js";
import {compareReplay,type Page} from "../src/prices/replay-fidelity.js";

const dir=process.argv[2];
if(!dir || process.argv.length!==3)throw new Error("usage: replay-fidelity.ts <local evidence directory>");
const read=(name:string)=>JSON.parse(readFileSync(join(dir,name+".json"),"utf8"));
const s=read("selection");
const rawFormat=existsSync(join(dir,"ohlcv.body"));
const page=(name:string):Page=>{
  if(!rawFormat)return {body:read(name),receipt:read(name+".receipt")};
  const {receipt:r,body}=readCapturedResponse(dir,name);
  return {body,receipt:{url:r.url,started_at:r.startedAt,received_at:r.receivedAt,status:r.status}};
};
const suffix=rawFormat?".body":".json";
const names=readdirSync(dir).filter(n=>/^range-unix-\d\d\.(json|body)$/.test(n)).sort();
if(names.some((n,i)=>n!=="range-unix-"+String(i).padStart(2,"0")+suffix))throw new Error("missing or mixed page file");
console.log(JSON.stringify(compareReplay({mint:s.mint,pool:s.pool,anchorSec:s.start_sec},page("ohlcv"),names.map(n=>page(n.slice(0,-suffix.length)))),null,2));
