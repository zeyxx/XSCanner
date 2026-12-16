import {createHash} from "node:crypto";
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";

const MAX_BYTES = 4 * 1024 * 1024;
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function privateDir(dir: string): void {
  const d = lstatSync(dir);
  if (!d.isDirectory() || d.isSymbolicLink() || d.uid !== process.getuid?.() ||
      (d.mode & 0o777) !== 0o700) throw new Error("unsafe evidence directory");
}
export function createRawRun(prefix: string): string {
  if (!/^[a-z0-9-]+$/.test(prefix)) throw new Error("invalid run prefix");
  const root = join(homedir(), ".config", "xscanner");
  mkdirSync(root, {recursive:true, mode:0o700});
  privateDir(root);
  return mkdtempSync(join(root, prefix + "-"));
}
function pathFor(dir: string, name: string, suffix: string): string {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error("invalid evidence name");
  privateDir(dir);
  return join(dir, name + suffix);
}
function save(path: string, bytes: string | Uint8Array) {
  writeFileSync(path, bytes, {flag:"wx",mode:0o600,flush:true});
}
export type RawReceipt = {
  schema: "http-raw-v1"; url: string; startedAt: string; receivedAt: string;
  status: number; bodySaved: boolean; bytes: number | null; sha256: string | null;
  reason: string | null;
};

/** Only for explicitly authorized read-only data acquisition. No auth headers,
 * redirects, retries, or error bodies persisted. Exact application response bytes
 * (after HTTP transport decompression), not wire-level packets. */
export async function captureRawResponse(
  dir: string, name: string, url: string, headers: HeadersInit,
  fetcher: typeof fetch = fetch,
): Promise<RawReceipt> {
  return captureRawRequest(dir, name, url, headers, {}, fetcher);
}

/** Raw-first RPC reads persist the endpoint URL in receipts and request maps,
 * so only credential-free https endpoints are allowed: no userinfo, no query
 * string, root path only. Credential-in-path providers (…/v2/<token>) rejected. */
export function assertCredentialFreeRpcUrl(url: string): string {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.username || u.password || u.search.length > 0 || u.hash.length > 0 ||
      (u.pathname !== "/" && u.pathname !== "")) throw new Error("unsafe RPC URL");
  return url;
}

export type RawRequest = { method?: "GET" | "POST"; body?: string };

/** Same guarantees as captureRawResponse, for read-only GET or POST queries
 * whose request body carries only public identifiers. */
export async function captureRawRequest(
  dir: string, name: string, url: string, headers: HeadersInit,
  request: RawRequest = {}, fetcher: typeof fetch = fetch,
): Promise<RawReceipt> {
  const u = new URL(url);
  const credentials = [...new Headers(headers).entries()]
    .filter(([k])=>/authorization|api[-_]?key|cookie|secret/i.test(k))
    .map(([k,v])=>k==="authorization" ? v.replace(/^[^ ]+ +/,"") : v)
    .filter(Boolean);
  if (request.body !== undefined && credentials.some(c=>request.body!.includes(c)))
    throw new Error("unsafe request body");
  const method = request.method ?? "GET";
  if (method === "GET" && request.body !== undefined) throw new Error("unsafe request body");
  if (method === "POST" && typeof request.body !== "string") throw new Error("missing request body");
  if (u.protocol !== "https:" || u.username || u.password ||
      [...u.searchParams.entries()].some(([k,v])=>{
        if(k==="token" && u.hostname==="pro-api.coingecko.com" &&
           /^\/api\/v3\/onchain\/networks\/solana\/pools\/[^/]+\/ohlcv\/minute$/.test(u.pathname) &&
           /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v))return false;
        return /key|secret|password|token|auth/i.test(k);
      }))
    throw new Error("unsafe request URL");
  const attemptPath = pathFor(dir,name,".attempt.json");
  const receiptPath = pathFor(dir,name,".receipt.json");
  const bodyPath = pathFor(dir,name,".body");
  const startedAt = new Date().toISOString();
  const bodySha256 = typeof request.body === "string"
    ? hash(Buffer.from(request.body, "utf8")) : null;
  save(attemptPath, JSON.stringify({
    schema:"http-raw-v1",url,startedAt,
    ...(method !== "GET" ? {method, requestBytes: Buffer.byteLength(request.body!, "utf8"), requestSha256: bodySha256} : {}),
  }));
  let status = 0, bytes: Buffer | null = null, reason: string | null = null;
  try {
    const response = await fetcher(url,{
      method, headers, ...(typeof request.body === "string" ? {body: request.body} : {}),
      redirect:"error",signal:AbortSignal.timeout(15000),
    });
    status = response.status;
    if (!response.ok) {
      await response.body?.cancel();
      reason = "http_error";
    } else {
      const reader = response.body?.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (reader) {
        try {
          while (true) {
            const item = await reader.read();
            if (item.done) break;
            size += item.value.byteLength;
            if (size > MAX_BYTES) {
              await reader.cancel();
              throw new Error("response_limit");
            }
            chunks.push(item.value);
          }
        } finally { reader.releaseLock(); }
      }
      bytes = Buffer.concat(chunks,size);
      const credentials = [...new Headers(headers).entries()]
        .filter(([name])=>/authorization|api[-_]?key|cookie|secret/i.test(name))
        .map(([name,value])=>name==="authorization" ? value.replace(/^[^ ]+ +/,"") : value)
        .filter(Boolean);
      if (credentials.some(c=>bytes!.includes(Buffer.from(c)))) {
        bytes = null;
        reason = "credential_echo";
      }
    }
  } catch (e) {
    // Do not copy exception messages from providers into local logs.
    bytes = null;
    reason = e instanceof Error && e.message === "response_limit" ? "response_limit" : "transport_error";
  }
  if (bytes !== null) save(bodyPath,bytes);
  const receipt: RawReceipt = {
    schema:"http-raw-v1",url,startedAt,receivedAt:new Date().toISOString(),status,
    bodySaved:bytes !== null,bytes:bytes?.length ?? null,sha256:bytes !== null ? hash(bytes) : null,reason,
  };
  save(receiptPath,JSON.stringify(receipt));
  if (reason !== null) throw new Error("capture failed: " + reason + " (HTTP " + status + ")");
  return receipt;
}

/** All derivations consume the verified stored bytes, including on offline replay. */
export function readCapturedResponse(dir: string, name: string): {receipt: RawReceipt; body: unknown} {
  const r = JSON.parse(readFileSync(pathFor(dir,name,".receipt.json"),"utf8")) as RawReceipt;
  if (r.schema !== "http-raw-v1" || !r.bodySaved || r.reason !== null || r.status < 200 || r.status >= 300)
    throw new Error("raw response unavailable");
  const bytes = readFileSync(pathFor(dir,name,".body"));
  if (bytes.length !== r.bytes || hash(bytes) !== r.sha256) throw new Error("raw response integrity mismatch");
  let body: unknown;
  try { body=JSON.parse(bytes.toString("utf8")); }
  catch { throw new Error("stored response is not valid JSON"); }
  return {receipt:r,body};
}
export function readCapturedJson(dir: string, name: string): unknown {
  return readCapturedResponse(dir,name).body;
}
