import {afterEach,describe,it,expect,vi} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {captureRawResponse} from "../src/experiment/raw-response.js";
const dirs:string[]=[];
afterEach(()=>{for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true});});
describe("stored X response replay",()=>{
 it("reprocesses saved GetXAPI bytes without another request or credential",async()=>{
  const d=mkdtempSync(join(tmpdir(),"x-replay-cli-"));dirs.push(d);
  const body={tweets:[{id:"1",text:"test",createdAt:"2026-12-01T10:00:00Z",author:{id:"a"}}],has_more:false};
  const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body)));
  await captureRawResponse(d,"getx","https://api.getxapi.com/twitter/tweet/advanced_search?q=test",{},fetcher);
  const run=(cutoff:string)=>JSON.parse(execFileSync(process.execPath,["--import","tsx","scripts/replay-x.ts",d,"getx",cutoff],{encoding:"utf8",env:{...process.env,GETXAPI_KEY:"",X_API_BEARER_TOKEN:""}}));
  expect(run("2026-12-01T10:00:01Z")).toMatchObject({provider:"getxapi",networkRequests:0,summary:{totalReturned:1,beforeCutoff:1}});
  expect(run("2026-12-01T09:59:59Z")).toMatchObject({summary:{totalReturned:1,beforeCutoff:0}});
  expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it("reprocesses official X counts from a saved response",async()=>{
  const d=mkdtempSync(join(tmpdir(),"x-replay-cli-"));dirs.push(d);
  const body={data:[{start:"2026-12-01T10:00:00Z",end:"2026-12-01T10:01:00Z",tweet_count:3}],meta:{total_tweet_count:3}};
  const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body)));
  await captureRawResponse(d,"official","https://api.x.com/2/tweets/counts/recent?query=test",{},fetcher);
  const result=JSON.parse(execFileSync(process.execPath,["--import","tsx","scripts/replay-x.ts",d,"official","2026-12-01T10:01:00Z"],{encoding:"utf8"}));
  expect(result).toMatchObject({provider:"official-x-counts",networkRequests:0,summary:{totalReturned:3,beforeCutoff:3}});
  expect(fetcher).toHaveBeenCalledTimes(1);
 });

});
