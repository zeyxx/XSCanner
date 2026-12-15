import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import type { AlertRecord } from "../src/collect/record.js";
import { settledMints } from "../src/prices/analyze.js";
import {createRawRun,captureRawResponse,readCapturedJson} from "../src/experiment/raw-response.js";
import { computeReturns, type Candle } from "../src/prices/returns.js";

/**
 * Reads data/alerts-*.jsonl, and for each mint old enough fetches minute candles from
 * GeckoTerminal (free, ~30 requests/min) and writes the returns after the first alert
 * to data/prices.jsonl. Read-only on the network, no key. A mint is skipped once a complete row exists.
 *
 * Usage: npm run prices -- --raw-retention-confirmed [--min-age <minutes>]   (default 65: a full hour plus a margin)
 */
const args=process.argv.slice(2);
if(args[0]!=="--raw-retention-confirmed" || !(args.length===1 || (args.length===3&&args[1]==="--min-age"&&/^\d+$/.test(args[2]!)))) {
  throw new Error("Usage: npm run prices -- --raw-retention-confirmed [--min-age <minutes>]");
}
const minAgeMin=args.length===3?Number(args[2]):65;
if(!Number.isSafeInteger(minAgeMin)||minAgeMin<65)throw new Error("min-age must be at least 65 minutes");
const PRICES_FILE = "data/prices.jsonl";
// Keep the existing minimum spacing; stop the run on capture/provider error.
const spacingMs=4_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type First = { mint: string; symbol: string | null; t0: string; alertPriceUsd: number | null };

function firstAlerts(): First[] {
  const byMint = new Map<string, First>();
  for (const f of readdirSync("data").filter((n) => /^alerts-.*\.jsonl$/.test(n)).sort()) {
    for (const line of readFileSync(`data/${f}`, "utf8").split("\n")) {
      if (!line.trim()) continue;
      const r = JSON.parse(line) as AlertRecord;
      if ("parseError" in r) continue;
      const m = r.message as { mint?: string; symbol?: string; alertedAt?: string; caps?: { priceUsd?: number } };
      if (!m.mint || !m.alertedAt) continue;
      const cur = byMint.get(m.mint);
      if (!cur || m.alertedAt < cur.t0)
        byMint.set(m.mint, { mint: m.mint, symbol: m.symbol ?? null, t0: m.alertedAt, alertPriceUsd: m.caps?.priceUsd ?? null });
    }
  }
  return [...byMint.values()];
}

function done(): Set<string> {
  if (!existsSync(PRICES_FILE)) return new Set();
  const rows = readFileSync(PRICES_FILE, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as { mint: string; returns: { complete: boolean } });
  return settledMints(rows);
}

let requestIndex=0;
async function getJson(url: string): Promise<{body:unknown; name:string}> {
  const name="market-"+String(requestIndex++);
  await captureRawResponse(evidenceDir,name,url,{accept:"application/json"});
  return {body:readCapturedJson(evidenceDir,name),name};
}

type Pair = { pairAddress: string; dexId: string; quoteToken?: { symbol?: string }; liquidity?: { usd?: number } };

async function resolvePool(mint: string): Promise<{pair:Pair|null;name:string}> {
  const raw=await getJson(`https://api.dexscreener.com/latest/dex/tokens/${mint}`);
  const body=raw.body as {pairs?:Pair[]};
  const pairs=body.pairs??[];
  pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
  return {pair:pairs[0]??null,name:raw.name};
}

const skip = done();
const nowSec = Math.floor(Date.now() / 1000);
const todo = firstAlerts().filter(
  (t) => !skip.has(t.mint) && nowSec - Date.parse(t.t0) / 1000 >= minAgeMin * 60,
);
console.log(`mints with alerts: ${firstAlerts().length}  already complete: ${skip.size}  to fetch: ${todo.length}`);

if(!todo.length)process.exit(0);
const evidenceDir=createRawRun("market-prices");
process.umask(0o077);
console.log("Private raw evidence:",evidenceDir);
for (const t of todo) {
  try {
    const t0Sec = Math.floor(Date.parse(t.t0) / 1000);
    const {pair,name:poolName} = await resolvePool(t.mint);
    if (!pair) {
      appendFileSync(
        PRICES_FILE,
        JSON.stringify({
          mint: t.mint,
          symbol: t.symbol,
          t0: t.t0,
          rawEvidence:{directory:evidenceDir,pool:poolName,candles:null},
          pool: null,
          dex: null,
          quote: null,
          currency: "usd",
          alertPriceUsd: t.alertPriceUsd,
          fetchedAt: new Date().toISOString(),
          returns: computeReturns([], t0Sec, nowSec),
        }) + "\n",
      );
      console.log(t.symbol ?? t.mint, "no pool found");
      await sleep(spacingMs);
      continue;
    }
    await sleep(spacingMs);
    const url =
      `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pair.pairAddress}/ohlcv/minute` +
      `?aggregate=1&limit=70&currency=usd&before_timestamp=${t0Sec + 3660}`;
    const raw=await getJson(url);
    const body=raw.body as { data: { attributes: { ohlcv_list: Candle[] } } };
    const returns = computeReturns(body.data.attributes.ohlcv_list, t0Sec, nowSec);
    appendFileSync(
      PRICES_FILE,
      JSON.stringify({
        mint: t.mint,
        symbol: t.symbol,
        t0: t.t0,
        rawEvidence:{directory:evidenceDir,pool:poolName,candles:raw.name},
        pool: pair.pairAddress,
        dex: pair.dexId,
        quote: pair.quoteToken?.symbol ?? null,
        currency: "usd",
        alertPriceUsd: t.alertPriceUsd,
        fetchedAt: new Date().toISOString(),
        returns,
      }) + "\n",
    );
    const r = returns.atMin;
    console.log(
      `${t.symbol ?? "?"} quote=${pair.quoteToken?.symbol ?? "?"} entry=${returns.entry} +5m=${r["5"]?.toFixed(1) ?? "n/a"} +15m=${r["15"]?.toFixed(1) ?? "n/a"} +60m=${r["60"]?.toFixed(1) ?? "n/a"} complete=${returns.complete}`,
    );
  } catch (err) {
    console.log(t.symbol ?? t.mint, "failed:", String(err));
    process.exitCode=1;
    break; // Do not continue acquiring when evidence or provider state is uncertain.
  }
  await sleep(spacingMs);
}
