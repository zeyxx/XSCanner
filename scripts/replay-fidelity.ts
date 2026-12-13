import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {compareReplay,type Page} from "../src/prices/replay-fidelity.js";

const dir=process.argv[2];
if(!dir || process.argv.length!==3)throw new Error("usage: replay-fidelity.ts <local evidence directory>");
const read=(name:string)=>JSON.parse(readFileSync(join(dir,name+".json"),"utf8"));
const s=read("selection");
const page=(name:string):Page=>({body:read(name),receipt:read(name+".receipt")});
const names=readdirSync(dir).filter(n=>/^range-unix-\d\d\.json$/.test(n)).sort();
if(names.some((n,i)=>n!=="range-unix-"+String(i).padStart(2,"0")+".json"))throw new Error("missing page file");
console.log(JSON.stringify(compareReplay({mint:s.mint,pool:s.pool,anchorSec:s.start_sec},page("ohlcv"),names.map(n=>page(n.slice(0,-5)))),null,2));
