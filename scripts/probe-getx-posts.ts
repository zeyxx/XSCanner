import {requireXCredential} from "../src/experiment/x-credentials.js";
import { appendFileSync, mkdirSync } from "node:fs";
import { createRawRun, captureRawResponse, readCapturedJson } from "../src/experiment/raw-response.js";
import { buildGetXApiBatchDetailUrl, parseGetXApiBatchDetail } from "../src/adapters/getxapi.js";

/**
 * Single-request acquisition for GetXAPI (`GET /twitter/tweet/batch_detail`).
 * One page, up to 100 numeric ids. Preserves raw response bytes separately
 * before writing the parsed projection to `data/x-posts.jsonl`.
 *
 * Usage: npm run probe:xposts -- --raw-retention-confirmed <id,id,...>
 */
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== "--raw-retention-confirmed" || !args[1] || args[1].startsWith("--")) {
  throw new Error("Usage: npm run probe:xposts -- --raw-retention-confirmed <id,id,...>");
}
const ids = args[1].split(",").map((s) => s.trim()).filter(Boolean);
const key = requireXCredential("GETXAPI_KEY");
const url = buildGetXApiBatchDetailUrl(ids);
const evidenceDir = createRawRun("getx-posts");
console.log("Private raw evidence:", evidenceDir);
const receipt = await captureRawResponse(evidenceDir, "posts", url, {Authorization: `Bearer ${key}`});
const raw = readCapturedJson(evidenceDir, "posts");
const parsed = parseGetXApiBatchDetail(raw);

process.umask(0o077);
mkdirSync("data", { recursive: true });
appendFileSync(
  "data/x-posts.jsonl",
  JSON.stringify({
    fetchedAt: new Date().toISOString(),
    rawEvidence: { directory: evidenceDir, name: "posts" },
    requestedIds: ids,
    status: receipt.status,
    sha256: receipt.sha256,
    notFound: parsed.notFound,
    posts: parsed.posts,
  }) + "\n",
);

console.log("status:", receipt.status, "sha256:", receipt.sha256);
console.log("returned:", parsed.posts.length, "notFound:", parsed.notFound.length);
for (const p of parsed.posts) {
  console.log("-", p.id, "|", p.createdAt, "| @" + (p.authorHandle ?? "?"), "|", p.likeCount, "likes |",
    "reply=" + p.inReplyToId, "conv=" + p.conversationId, "quote=" + p.quotedId);
  console.log("  ", p.text.replace(/\s+/g, " ").slice(0, 240));
}
