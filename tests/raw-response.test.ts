import {afterEach, describe, expect, it, vi} from "vitest";
import {mkdtempSync, readFileSync, writeFileSync, rmSync, statSync, chmodSync, existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {captureRawResponse,readCapturedJson} from "../src/experiment/raw-response.js";
const dirs:string[]=[];
function dir(){const d=mkdtempSync(join(tmpdir(),"raw-first-test-"));dirs.push(d);return d;}
afterEach(()=>{for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true});});
const url="https://example.test/data?q=public";
const auth={Authorization:"Bearer synthetic-key"};
describe("raw-first HTTP acquisition (mocked, no network)",()=>{
  it("preserves exact bytes and unknown fields before offline interpretation",async()=>{
    const d=dir(),raw=' { "tweets": [], "unknown": [1,2], "unicode": "é" }\n';
    const f=vi.fn<typeof fetch>().mockResolvedValue(new Response(raw));
    const r=await captureRawResponse(d,"a",url,auth,f);
    expect(readFileSync(join(d,"a.body"),"utf8")).toBe(raw);
    expect(r.bytes).toBe(Buffer.byteLength(raw));
    expect(r.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(statSync(join(d,"a.body")).mode&0o777).toBe(0o600);
    expect(readCapturedJson(d,"a")).toEqual({tweets:[],unknown:[1,2],unicode:"é"});
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][1]?.redirect).toBe("error");
    for(const n of ["a.attempt.json","a.receipt.json"])
      expect(readFileSync(join(d,n),"utf8")).not.toContain("synthetic-key");
  });
  it("retains a malformed successful response but cannot derive JSON",async()=>{
    const d=dir(),f=vi.fn<typeof fetch>().mockResolvedValue(new Response("not JSON"));
    await captureRawResponse(d,"a",url,auth,f);
    expect(readFileSync(join(d,"a.body"),"utf8")).toBe("not JSON");
    expect(()=>readCapturedJson(d,"a")).toThrow();
  });
  it("rejects altered stored bytes",async()=>{
    const d=dir(),f=vi.fn<typeof fetch>().mockResolvedValue(new Response("{}"));
    await captureRawResponse(d,"a",url,auth,f);
    writeFileSync(join(d,"a.body"),"[]");
    expect(()=>readCapturedJson(d,"a")).toThrow(/integrity/);
  });
  it("records HTTP failure without persisting an error body that may echo secrets",async()=>{
    const d=dir(),f=vi.fn<typeof fetch>().mockResolvedValue(new Response("synthetic-key",{status:429}));
    await expect(captureRawResponse(d,"a",url,auth,f)).rejects.toThrow(/429/);
    expect(existsSync(join(d,"a.body"))).toBe(false);
    expect(JSON.parse(readFileSync(join(d,"a.receipt.json"),"utf8"))).toMatchObject({status:429,bodySaved:false,reason:"http_error"});
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("limits response size and records transport failures without leaking messages",async()=>{
    const d=dir(),f=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("x".repeat(4*1024*1024+1))).mockRejectedValueOnce(new Error("synthetic-key"));
    await expect(captureRawResponse(d,"a",url,auth,f)).rejects.toThrow(/response_limit/);
    await expect(captureRawResponse(d,"b",url,auth,f)).rejects.toThrow(/transport_error/);
    expect(existsSync(join(d,"a.body"))).toBe(false);
    expect(readFileSync(join(d,"b.receipt.json"),"utf8")).not.toContain("synthetic-key");
  });
  it("does not preserve an obvious credential echo in a successful response",async()=>{
    const d=dir(),f=vi.fn<typeof fetch>().mockResolvedValue(new Response('{"unexpected":"synthetic-key"}'));
    await expect(captureRawResponse(d,"a",url,auth,f)).rejects.toThrow(/credential_echo/);
    expect(existsSync(join(d,"a.body"))).toBe(false);
    expect(readFileSync(join(d,"a.receipt.json"),"utf8")).not.toContain("synthetic-key");
  });
  it("fails before acquisition for unsafe storage, URLs or repeated attempt names",async()=>{
    const d=dir(),f=vi.fn<typeof fetch>().mockResolvedValue(new Response("{}"));
    chmodSync(d,0o755);
    await expect(captureRawResponse(d,"a",url,auth,f)).rejects.toThrow(/unsafe/);
    chmodSync(d,0o700);
    await expect(captureRawResponse(d,"a","https://example.test/?api_key=secret",auth,f)).rejects.toThrow(/unsafe/);
    expect(f).not.toHaveBeenCalled();
    await captureRawResponse(d,"a",url,auth,f);
    await expect(captureRawResponse(d,"a",url,auth,f)).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
  });
});
