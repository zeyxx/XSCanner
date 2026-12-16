import {afterEach, describe, expect, it, vi} from "vitest";
import {mkdtempSync, readFileSync, writeFileSync, rmSync, statSync, chmodSync, existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {captureRawResponse,captureRawRequest,readCapturedJson,assertCredentialFreeRpcUrl} from "../src/experiment/raw-response.js";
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
  it("posts a public request body, records only its digest and rejects credential echoes in it", async()=>{
    const d=dir(),f=vi.fn<typeof fetch>().mockResolvedValue(new Response('[{"jsonrpc":"2.0","id":1,"result":{"value":null}}]'));
    const body='[{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["mint",{"encoding":"base64"}]}]';
    const r=await captureRawRequest(d,"a","https://rpc.example.test",{ "content-type":"application/json" },{method:"POST",body},f);
    expect(r.status).toBe(200);
    const call=f.mock.calls[0];
    expect(call[1]?.method).toBe("POST");
    expect(call[1]?.body).toBe(body);
    const attempt=readFileSync(join(d,"a.attempt.json"),"utf8");
    expect(JSON.parse(attempt)).toMatchObject({method:"POST",requestBytes:Buffer.byteLength(body)});
    expect(attempt).not.toContain("getAccountInfo");
    expect(JSON.parse(attempt).requestSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(readCapturedJson(d,"a")).toEqual([{jsonrpc:"2.0",id:1,result:{value:null}}]);
  });
  it("refuses a POST body carrying a credential or a GET with a body", async()=>{
    const d=dir(),f=vi.fn<typeof fetch>().mockResolvedValue(new Response("{}"));
    await expect(captureRawRequest(d,"a",url,auth,{method:"POST",body:'{"x":"synthetic-key"}'},f)).rejects.toThrow(/body/);
    await expect(captureRawRequest(d,"b",url,auth,{method:"GET",body:"{}"},f)).rejects.toThrow(/body/);
    await expect(captureRawRequest(d,"c",url,auth,{method:"POST"},f)).rejects.toThrow(/body/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("raw-first RPC endpoint guard",()=>{
  it("accepts only credential-free https root endpoints",()=>{
    expect(assertCredentialFreeRpcUrl("https://api.mainnet-beta.solana.com")).toBe("https://api.mainnet-beta.solana.com");
    expect(assertCredentialFreeRpcUrl("https://api.mainnet-beta.solana.com/")).toBe("https://api.mainnet-beta.solana.com/");
    for (const bad of [
      "https://rpc.example/v2/credential-token",
      "https://rpc.example/?api-key=secret",
      "https://user:pass@rpc.example/",
      "http://api.mainnet-beta.solana.com",
      "https://rpc.example/#frag",
    ]) expect(()=>assertCredentialFreeRpcUrl(bad)).toThrow("unsafe RPC URL");
  });
});
