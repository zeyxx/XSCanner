import {requireXCredential} from "../src/experiment/x-credentials.js";
import { appendFileSync, mkdirSync } from "node:fs";
import { createRawRun, captureRawResponse, readCapturedJson } from "../src/experiment/raw-response.js";
import { buildGetXApiSearchUrl, parseGetXApiPage, summarizeGetXApiPage } from "../src/adapters/getxapi.js";

/**
 * Single-request probe for GetXAPI (`GET /twitter/tweet/advanced_search`).
 * Stops after one page (never follows `next_cursor`). Preserves response bytes separately before writing parsed summary
 * to `data/getxapi-probe.jsonl` so we can verify payload shape and dashboard credit delta.
 *
 * Usage: npm run probe:getxapi -- --raw-retention-confirmed <mint_or_query> [cutoff_iso]
 */
const args = process.argv.slice(2);
if (args.length < 2 || args.length > 3 || args[0] !== "--raw-retention-confirmed" || !args[1] || args[1].startsWith("--")) {
  throw new Error("Usage: npm run probe:getxapi -- --raw-retention-confirmed <mint_or_query> [cutoff_iso]");
}
const queryArg = args[1];
const cutoffArg = args[2];
const cutoffMs = cutoffArg ? Date.parse(cutoffArg) : undefined;
if (cutoffMs !== undefined && !Number.isFinite(cutoffMs)) throw new Error("Invalid cutoff");
const key = requireXCredential("GETXAPI_KEY");
const url = buildGetXApiSearchUrl(queryArg, { product: "Latest" });
const evidenceDir = createRawRun("getx-probe");
console.log("Private raw evidence:", evidenceDir);
const receipt = await captureRawResponse(evidenceDir,"getx",url,{Authorization:`Bearer ${key}`,accept:"application/json"});
const status = receipt.status;
const raw = readCapturedJson(evidenceDir,"getx");
process.umask(0o077);
const page = parseGetXApiPage(raw);
const summary = summarizeGetXApiPage(page, cutoffMs);

mkdirSync("data", { recursive: true });
appendFileSync(
  "data/getxapi-probe.jsonl",
  JSON.stringify({
    fetchedAt: new Date().toISOString(),
    rawEvidence: { directory: evidenceDir, name:"getx" },
    query: queryArg,
    cutoffIso: cutoffArg ?? null,
    status,
    summary,
    page,
  }) + "\n",
);

console.log("status:", status);
console.log("summary:", summary);
if (page.tweets[0]) {
  console.log("newest tweet:", {
    id: page.tweets[0].id,
    createdAt: page.tweets[0].createdAt,
    authorHandle: page.tweets[0].authorHandle,
    authorFollowers: page.tweets[0].authorFollowers,
  });
}
