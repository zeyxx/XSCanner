import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { canWritePilotLine, PILOT_LIMITS, pilotMode, projectPilotRecord } from "../src/collect/pilot.js";

const URL = "wss://api.trenchscanner.app/v1/model-alerts";
function privateKey(): string {
  const dir = join(homedir(), ".config", "xscanner");
  const uid = process.getuid?.();
  const d = lstatSync(dir);
  if (uid === undefined || !d.isDirectory() || d.isSymbolicLink() || d.uid !== uid ||
      (d.mode & 0o777) !== 0o700) throw new Error("unsafe credential directory");
  const fd = openSync(join(dir, "model-alert.key"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.uid !== uid || s.nlink !== 1 || ![0o600,0o400].includes(s.mode & 0o777) ||
        s.size > 128) throw new Error("unsafe credential file");
    const key = readFileSync(fd, "utf8").trim();
    if (!/^tsma_[A-Za-z0-9_-]{43}$/.test(key)) throw new Error("invalid Model Alert key shape");
    return key;
  } finally { closeSync(fd); }
}

let mode: ReturnType<typeof pilotMode>;
try { mode = pilotMode(process.argv.slice(2)); }
catch { console.error("Invalid collection flags; no connection attempted."); process.exit(2); }
if (mode === "dry_run") {
  console.log("DRY RUN ONLY: no credential read, no files created, no provider connection.", PILOT_LIMITS);
  process.exit(0);
}

// --rights-confirmed is an operator attestation, not a legal permission check.
process.umask(0o077);
let key: string;
try { key = privateKey(); }
catch { console.error("Credential unavailable or unsafe. No connection attempted."); process.exit(2); }
mkdirSync("data", { recursive: true, mode: 0o700 });
const d = lstatSync("data");
if (!d.isDirectory() || d.isSymbolicLink() || d.uid !== process.getuid?.() ||
    (d.mode & 0o777) !== 0o700) {
  console.error("Unsafe data directory. No connection attempted."); process.exit(2);
}
const runId = randomUUID();
const file = join("data", `alerts-pilot-${runId}.jsonl`);
const receipt = join("data", `receipt-pilot-${runId}.json`);
const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
const startedAt = new Date().toISOString();
const deadline = performance.now() + PILOT_LIMITS.seconds * 1000;
let records = 0, bytes = 0, opened = false, done = false;
let ws: WebSocket | undefined;
let timer: ReturnType<typeof setTimeout>;
function finish(reason: string, exitCode: number): never {
  if (done) process.exit(exitCode);
  done = true;
  clearTimeout(timer);
  try { ws?.close(); } catch { /* process exits after receipt */ }
  try {
    closeSync(fd);
    writeFileSync(receipt, JSON.stringify({
      schemaVersion: "model-alert-pilot-v1", runId, source: URL, startedAt,
      endedAt: new Date().toISOString(), socketOpened: opened,
      authenticatedByValidMessage: records > 0, reason, exitCode, records, bytes,
      limits: PILOT_LIMITS, retries: 0, population: "selected_alert",
      projection: "minimal-pilot-v1", rights: "operator_attested",
    }) + "\n", { flag: "wx", mode: 0o600 });
  } catch {
    console.error("Receipt or output failure."); process.exit(3);
  }
  console.log("Pilot stopped:", reason, "records:", records, "bytes:", bytes);
  process.exit(exitCode);
}
timer = setTimeout(() => finish("time_limit", 0), PILOT_LIMITS.seconds * 1000);
process.once("SIGINT", () => finish("operator_interrupt", 2));
process.once("SIGTERM", () => finish("operator_stop", 2));
try { ws = new WebSocket(URL); }
catch { finish("socket_creation_error", 2); }
ws.addEventListener("open", () => {
  if (performance.now() >= deadline) finish("time_limit", 0);
  opened = true;
  try { ws!.send(JSON.stringify({ key })); } catch { finish("auth_send_error", 2); }
});
ws.addEventListener("message", (event) => {
  if (performance.now() >= deadline) finish("time_limit", 0);
  if (typeof event.data !== "string" || Buffer.byteLength(event.data) > PILOT_LIMITS.frameBytes) finish("unexpected_frame", 2);
  const record = projectPilotRecord(event.data, new Date());
  if (!record) finish("invalid_or_unexpected_alert", 2);
  const line = Buffer.from(JSON.stringify(record) + "\n");
  if (!canWritePilotLine(records, bytes, line.length)) finish("output_limit", 0);
  try {
    if (writeSync(fd, line) !== line.length) finish("short_write", 3);
  } catch { finish("write_error", 3); }
  records++; bytes += line.length;
  if (records === PILOT_LIMITS.records) finish("record_limit", 0);
});
ws.addEventListener("close", (event) => finish(`socket_closed_${event.code}`, 2));
ws.addEventListener("error", () => finish("socket_error", 2));
