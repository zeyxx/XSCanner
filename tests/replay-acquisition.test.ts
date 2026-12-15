import {execFileSync} from "node:child_process";
import {afterEach,describe,it,expect,vi} from "vitest";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {acquireReplay,MAX_REQUESTS} from "../scripts/acquire-replay.js";
const q={mint:"A".repeat(32),pool:"B".repeat(32),anchorSec:1800};
const dirs:string[]=[];
const dir=()=>{const p=mkdtempSync(join(tmpdir(),"rf-test-"));dirs.push(p);return p;};
afterEach(()=>{for(const p of dirs.splice(0))rmSync(p,{recursive:true,force:true});});
const bars={meta:{base:{address:q.mint},quote:{address:"C".repeat(32)}},data:{attributes:{ohlcv_list:[[1800,2,2,2,2,0]]}}};
const page=(next_cursor:string|null)=>({meta:{next_cursor},data:[]});
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
const manifest=(p:string)=>JSON.parse(readFileSync(join(p,"acquisition.json"),"utf8"));
describe("bounded replay acquisition",()=>{
 it("captures complete evidence and follows cursor",async()=>{
  const p=dir(),f=vi.fn<typeof fetch>().mockResolvedValueOnce(response(bars)).mockResolvedValueOnce(response(page("a+b"))).mockResolvedValueOnce(response(page(null)));
  const r=await acquireReplay(q,p,"test-key",f);
  expect(r.attempted).toBe(3);expect(r.result.paginationComplete).toBe(true);
  expect(new URL(String(f.mock.calls[2][0])).searchParams.get("cursor")).toBe("a+b");
  expect(f.mock.calls[0][1]?.redirect).toBe("error");
  expect(manifest(p).status).toBe("complete");
  expect(readFileSync(join(p,"ohlcv.body"),"utf8")).toBe(JSON.stringify(bars));
  const offline=JSON.parse(execFileSync(process.execPath,["--import","tsx","scripts/replay-fidelity.ts",p],{encoding:"utf8"}));
  expect(offline).toEqual(r.result);
  expect(readFileSync(join(p,"ohlcv.receipt.json"),"utf8")).not.toContain("test-key");
 });
 it("stops at cap without producing a comparison",async()=>{
  const p=dir(),f=vi.fn<typeof fetch>().mockResolvedValueOnce(response(bars)).mockResolvedValueOnce(response(page("a"))).mockResolvedValueOnce(response(page("b"))).mockResolvedValueOnce(response(page("c")));
  await expect(acquireReplay(q,p,"test-key",f)).rejects.toThrow("budget");
  expect(f).toHaveBeenCalledTimes(MAX_REQUESTS);expect(manifest(p)).toMatchObject({status:"unavailable",attempted:4});
 });
 it("records HTTP error and never retries",async()=>{
  const p=dir(),f=vi.fn<typeof fetch>().mockResolvedValueOnce(response({},429));
  await expect(acquireReplay(q,p,"test-key",f)).rejects.toThrow("429");
  expect(f).toHaveBeenCalledTimes(1);expect(manifest(p).attempted).toBe(1);
 });
 it("rejects open window before any request",async()=>{
  const f=vi.fn<typeof fetch>();
  await expect(acquireReplay({...q,anchorSec:Math.floor(Date.now()/60000)*60},dir(),"test-key",f)).rejects.toThrow("window not closed");
  expect(f).not.toHaveBeenCalled();
 });
 it("rejects repeated cursor",async()=>{
  const p=dir(),f=vi.fn<typeof fetch>().mockResolvedValueOnce(response(bars)).mockResolvedValueOnce(response(page("a"))).mockResolvedValueOnce(response(page("a")));
  await expect(acquireReplay(q,p,"test-key",f)).rejects.toThrow("invalid pagination");
  expect(f).toHaveBeenCalledTimes(3);
 });
});
