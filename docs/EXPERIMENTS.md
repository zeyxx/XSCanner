# Experiment ledger

One row per test. A row has a question, a method, a result, credits spent, and what it does not answer.
No X credit is spent to answer a question a document or his code already answers.
No second paid call until the first call's body has been read and written here.

## Batches

### A — no X credits. Already closed, or closed by reading.

| Hole | Question | Result | Credits |
|---|---|---|---|
| 1 | Does anyone consume an X-then-chain signal? | No symbol in his tree. Cut, not a finding that the signal is useless. | 0 |
| 3 price | Is recent counts billed per request? | Yes. $0.005 per request. Docs read 2026-11-06. See below E1. | 0 |
| 7 | Must we refetch chain flags? | No. He already computes mayhem, bundled supply, and Dex orders. They arrive in the request or the check is skipped. | 0 |
| 9 | Is post-text cosine his coordination method? | No. His brief is accounts that behave alike. | 0 |

### B — no X credits. Still open. Do not buy an answer.

| Hole | Why a counts call does not answer it | How it closes |
|---|---|---|
| 2 | A counts body has no timestamp of his scan. | His logs or DB: age of the mint at `noteNarrativeWanted`. Config only: scan every 1 minute, fast path if a young launch holds the band floor for 2.5 s (`render.yaml`). That is a ceiling on cadence, not the measured age. |
| 4 | One mint is not a universe of same-age mints. | A caller sends the cohort, or we store births over time. Do not query X for every new mint to build it. |
| 5 | One mint has no siblings. | Same. Needs a set. Do not spend to invent the set. |
| 6 | Counts does not say if a string is a mint. | Closed by E3. A free account read. Not an X call. |
| 8 | A mint query misses replies that do not repeat the mint. | A later query on `linkedXRef`, only when a caller sends one. Not in the first call. |

### C — one paid call. Stop after the body. Do not follow the next page.

Question: for a 7-day minute window, how many bins are in the first page, and is `next_token` set?

Method: `GET /2/tweets/counts/recent`, `granularity=minute`, one query, one request. Write the bin count, whether `next_token` is present, and the raw meta. Do not request the next page.

That one body also confirms the doc: bins with `tweet_count`, not posts.

It does not confirm the billed amount. That is the console. If the console is not open, do not send a second request to "see the charge".

A repeat the same UTC day, to test dedup, is a second request. Forbidden until this row exists and the console can show the delta.

### D — do not buy

Post search. $0.005 per post returned. A page of 100 is $0.50. Only after a counts bin is hot, and only for a sample. Not this batch.

## E1 — counts price and shape, from the docs

Date: 2026-11-06.
Credits: 0.
Sources: `https://docs.x.com/x-api/getting-started/pricing`, `https://docs.x.com/x-api/posts/counts/introduction`, `https://docs.x.com/x-api/posts/get-count-of-recent-posts`.

- Counts recent: $0.005 per request. Counts all: $0.010 per request.
- Recent window: 7 days. Granularity: minute, hour (default), day.
- Body: time bins and `tweet_count`. Not posts.
- Recent reference has `next_token`. A window can take more than one request.
- Full-archive intro: a minute page holds 31 days. Recent is 7 days. Whether that page size applies to recent is not written on the recent page. Batch C measures it.

## E2 — recent minute page, one request

Date: 2026-11-06.
Credits: one successful request. Expected $0.005 if the docs hold. The billed amount was not read from the console. Two earlier requests were HTTP 400 (our `end_time` was too fresh, then `start_time` was before the 7-day floor). Those did not return bins. Whether a 400 is billed is not in this row.

Query: `solana -is:retweet`. Granularity: minute. Window: `2026-10-30T16:45:17Z` to `2026-11-06T16:40:17Z`. One request. Next page not requested.

- Status 200. Body is time bins, not posts.
- `bin_count`: 10076.
- `next_token`: absent.
- `total_tweet_count`: 354561.
- `zero_bins`: 0. `max` in one minute: 1500.
- The bin count matches the minute span of the window. A full 7-day minute series fits in one page. The page cap is at least 10076. The cap above that was not measured. Do not buy a wider window to find it.

This does not say a quiet mint returns a bin for every empty minute. This query had no empty minute. A mint call is a later row.

## E3 — a base58 string is not a mint

Date: 2026-11-06.
Credits: 0. RPC: `https://api.mainnet-beta.solana.com`, `getAccountInfo`.

| String | Result |
|---|---|
| USDC mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | owner `Tokenkeg…`, not executable, data present |
| `9zB5wRarXMj86MymwLumSKA1Dx35zPqqKfcZtK1Spump` | same owner, not executable, data present |
| wallet `9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM` | owner System program, not executable, empty data |
| a transaction signature, length 88 | RPC error `-32602 WrongSize`. No account. |

A signature is rejected by size. A mint and a wallet are both valid addresses. Only the account read separates them.

## E4 — Token-2022 is also a mint

Date: 2026-11-06.
Credits: 0. Same RPC, `getAccountInfo`.

| String | Result |
|---|---|
| PYUSD `2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo` | owner `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`, not executable, data present |
| `HEM1NM9vpVjeSkH5jkvTG5bDe7ZbFNvM6vWRJqghpump` | same owner, not executable, data present |

The rule is not "owner is Tokenkeg". A mint is an account owned by Tokenkeg or Token-2022, not executable, with data. A wallet stays on the System program. A signature is still rejected by size.

## E5 — credit balance, not a per-request invoice

Date: 2026-11-06.
Credits: one read of `get_usage_credits` on the official MCP. Whether that read itself is billed is not separated here.

- `prepaid_balance`: 4.99
- `free_balance`: 0
- `total_balance`: 4.99

The operator said the test grant was $5. This read is the first balance we measured. If the grant was $5.00 and nothing else was spent, $0.01 is gone. That is two $0.005 charges, or one $0.01 charge. It cannot be assigned to the successful counts request, the two HTTP 400s, or this read. No balance was taken before those calls.

## E6 — a quiet mint still returns empty minutes

Date: 2026-11-06.
Credits: one `get_posts_counts_recent` call. Next page not requested.

Query: `9zB5wRarXMj86MymwLumSKA1Dx35zPqqKfcZtK1Spump`. Granularity: minute. Window: `2026-10-30T17:10:50Z` to `2026-11-06T17:05:50Z`.

- `bin_count`: 10076. `next_token`: absent.
- `zero_bins`: 10043. `nonzero_bins`: 33. `max` in one minute: 1.
- `total_tweet_count`: 33. Sum of bins: 33.
- Empty minutes are returned as `tweet_count: 0`. A quiet query does not shrink the page.

Balance immediately before: 4.99. Balance after this call: 4.98. The usage read between them did not move the balance on the previous pair of reads (E5, then the read just before this call, both 4.99). The one-cent drop belongs to this counts request, at the precision of the balance field. The docs say $0.005 per request. A half-cent cannot be read on a cent field. This does not prove the price is $0.01.

## E7 — GetXAPI vs Official X counts on 30 collected mints

Date: 2026-11-14.
Script: `npm run compare:x` (`data/compare-x.jsonl`, joined with `data/prices.jsonl`).
Credits spent (verified by user on provider dashboards):
- Official X `GET /2/tweets/counts/recent`: 30 requests = **$0.15** (**$0.005/request**, confirms E1).
- GetXAPI `GET /twitter/tweet/advanced_search` (1 page, `product=Latest`): **$0.001/request** (30 requests = **$0.03**).

Coverage (`n = 30` mints with complete 60m GeckoTerminal price paths):
- Any mention of mint address (before or after `t0`): Official **20/30 (67%)**, GetXAPI **17/30 (57%)**.
- Mention strictly before `t0`: Official **9/30 (30%)**, GetXAPI **5/30 (17%)**.
- Volume match: exact match on 19/30 mints; GetXAPI returned strictly fewer tweets than Official on 11/30 mints (e.g. `WATER` 0 vs 8, `DESU` 2 vs 10, `BOT` 1 vs 6).

Descriptive returns by pre-`t0` presence (exploratory `n = 30`, no fees/slippage/liquidity):
- Official `pre > 0` (`n = 9`): `+5m` median +36.6% (67% up), `+15m` -51.1%, `+60m` -53.4% (0% up), `peak60` median +123.3%.
- Official `pre = 0` (`n = 21`): `+5m` median -15.0% (38% up), `+15m` -20.6%, `+60m` -34.8% (19% up), `peak60` median +175.9%.
- GetXAPI `pre > 0` (`n = 5`): `+5m` median -8.7%, `+60m` -46.5% (0% up), `peak60` median +123.3%.
- GetXAPI `pre = 0` (`n = 25`): `+5m` median -7.5%, `+60m` -43.6% (16% up), `peak60` median +175.9%.

What this does not answer:
- Statistical significance (`n = 30` is too small).
- Discussions without the raw mint address (ticker/name or `links.twitter` replies).
- Whether X adds value beyond TokenSage (still blocked on `outcomes` export from GCR).

## X2-A — Synthetic acquisition-policy comparison (local candidate, 2026-12-02)

**Scope:** offline simulation; no requests, credentials, spend, trading, real labels or provider billing assumptions. This is not a production budget governor. Reuses the local X4.1 observation gate, X4.2 raw mention dynamics and X4.3 sample-only author-coordination heuristic. The latter is not an authenticity classifier or an effective-voices estimate.

Reproduce with Node 22 and the existing locked dependencies:
`node --import tsx scripts/experiment-acquisition.ts`

- Fixed population of 60 synthetic candidates: 20 high velocity, 30 steady, 10 missing counts. Each regime has 16 constructed positive recurring-trace diagnostics.
- Same 12 equal-cost enrichment units per repetition, 100 deterministic seeds (0..99), four policies. Selection depends only on candidate ID, velocity/availability and seed, never the hidden diagnostic. Tie breaks and exploration use SHA-256 rankings. Exploration includes missing counts.
- Regimes: positive association, approximately neutral, inverse association between velocity and constructed diagnostics. These are deliberately designed counterfactuals, not observed market regimes.
- Mean diagnostics retrieved:

| Policy (exploitation/exploration) | Positive | Neutral | Inverse |
|---|---:|---:|---:|
| 0/12 | 3.38 | 3.21 | 3.24 |
| 9/3 | 6.22 | 2.96 | 1.74 |
| 6/6 | 5.18 | 3.08 | 2.25 |
| 12/0 | 7.43 | 3.06 | 1.17 |

Mean selections among the 10 candidates with missing counts: 2.09, 0.58, 1.11, 0 respectively. Distinct candidates ever selected across 100 repetitions: 60, 59, 60, 20 respectively.

The same output was reproduced byte-for-byte in a second isolated execution. Result SHA-256: `9aadea5a228778905bde211451171298a732dd29caee2f844d921b1561ff6965`. Local qualification: 105 tests in 14 files, CLI type check PASS. No real provider requests.

**Interpretation:** exploitation can help when the prioritization signal is informative, and can harm when it is not. Preserve an exploration lane and record sampling eligibility and probabilities in any later real study. Do not select a production exploration fraction from this simulation. Repetitions vary the selection seed, not the population; diagnostics are constructed to match the heuristic, so this does not establish detection quality, unbiased estimates, latency, monetary savings or financial value. Equal enrichment units do not model per-post prices, pagination, variable provider coverage, repeated calls, or time-dependent availability. Live policy, data rights, budget and provider admission remain separate decisions.

## X5-A — Long Tail vertical slice (local synthetic candidate, 2026-12-02)

Run offline: `node --import tsx scripts/demo-long-tail.ts`. Uses the existing locked dependencies. No credentials, network or real data are required. The demo projects a synthetic Model Alert, rejects social features at the original alert time, derives raw mention dynamics from a later available observation, runs the sample-only author heuristic and qualifies a separate retrospective market outcome. No TokenSage or TrenchScanner production integration is claimed.

Market contract: [CoinGecko Pool OHLCV Chart by Pool Address](https://docs.coingecko.com/reference/pool-ohlcv-contract-address), documentation consulted 2026-12-02. Request construction binds Solana, pool, mint, USD, one-minute aggregation, 60 bars, explicit end and no empty-interval filling. Admission checks response metadata for token membership and exact minute coverage, rejects duplicates, invalid OHLCV and unavailable evidence, then reuses computeReturns. A supplied request URL and timestamps are not authenticated transport provenance; pool identity and quote-side semantics need live qualification. The strict gate deliberately abstains on sparse pools. This is separate from the historical tolerant price path, whose complete flag means elapsed time, not full coverage.

Observed synthetic receipt: original alert unavailable (observation_not_available_at_cutoff), 80 mentions, EWMA velocity 3.38201854672898; descriptive constructed market returns +5%, +15%, +60% at 5/15/60 min from the later minute-aligned anchor. These values are fixture design, not empirical market results. Two isolated executions byte-identical. SHA-256: `7ed70a42e635ba9dcc07cf33d11df5220dc3fc35ff1389b889ce0aa931999f5c`. Build, CLI check, 110 tests in 15 files PASS; zero provider calls.

**Remaining gates:** confirmed lawful retention/use and valid credentials, explicitly bounded live acquisition, actual receipt capture, provider and pool semantics, sampled-post coverage and author attribution, measured costs, and independent real-market evaluation. The demo does not meet the hackathon's real API-use requirement yet. No deployed integration, no calibrated effective voices, no ablation or executable PnL. No live execution implied by this record.

## RF-01 — Replay Fidelity (2026-12-12 observation; local v0.2 candidate)

Public market-provider comparison only, not a TrenchScanner alert, strategy evaluation or an XScanner feature ablation. The first trending Solana pool with 30–300 reported h1 buys+sells and creation before the selected window was chosen. Pool PENGUIN/SOL, 17:35–18:35 UTC; 4 attempted market requests (3 HTTP 200, 1 HTTP 400). The range endpoint rejected ISO timestamps and accepted UNIX seconds in this test. Pagination returned a terminal null cursor. Raw responses and receipts remain private on the workstation, outside Git.

Reproduce against the local evidence directory:
`node --import tsx scripts/replay-fidelity.ts <evidence-directory>`

Observed: 133 unique in-window trades, 43 matched minutes, 17 minutes with neither returned candle nor trade, 16 candles before the window and one at its exclusive end. Median absolute high/low/volume differences approximately zero; maximum high/low differences 1.6887376% / 1.8914577%. Above 0.01%: high 18/43, low 11/43, volume 0/43. Strict existing market outcome validator abstains (invalid_candle); its contract is unchanged. The new comparison does not imply a continuous price series.

Limits: single nonrandom pool/window; both views from one provider; no independent ground truth, orderbook, quote execution, alert or financial PnL. Receipt checks bind local supplied request/time/pagination, not authenticated origin. A terminal cursor establishes provider-reported pagination only. Trades flagged anomalous are counted and included descriptively; no inference about their validity. No live acquisition CLI or production integration in this candidate. No raw provider data or credentials in Git; verify retention/publication terms before sharing evidence.

## RF-02 — Bounded acquisition v0.3 (2026-12-13, local candidate)

Explicit CLI: `node --import tsx scripts/acquire-replay.ts --live <selection.json>`. It reuses the v0.2 comparator, accepts one closed 60-minute window, obtains the credential locally from the keyring, stores request attempts, receipts and responses in a new private local directory, rejects redirects, and stops without retries at four requests (one candle request plus at most three trade pages). The size check occurs after reading the response body; it is not a streaming memory bound. No scheduler, discovery, production service or partner integration.

Five new mocked acquisition tests (pagination, request cap, HTTP failure, open window, repeated cursor); build and CLI typecheck PASS, 128/128 tests in 17 files. Real qualification repeated the same RF-01 pool/window: two requests, one terminal trade page, 133 trades, 43 matched minutes, 17 neither; same descriptive extrema/volume deviations as RF-01. Offline replay from the newly captured evidence matched the saved comparison byte for byte. This is a repeatability check, not an independent sample, and live multipage behavior remains unqualified. No executable PnL or ablation claim. Six of twenty previously budgeted market request attempts used cumulatively; separate initial key qualification excluded. No new paid service. Evidence kept private; provider retention/publication terms still to verify before release.

## X3-A — Explicit-reference attribution gate (2026-12-15, local candidate)

Motivation: descriptive private alert archive audit, 34,626 eligible alert rows, 10,980 with a different candidate address sharing the ticker in the preceding 24 hours (31.7%); 6,933 with matching ticker and name (20.0%). Strict earlier timestamps, same-second observations excluded. Selected alerts, normalized labels, unvalidated address candidates; not a measured X attribution error rate or a universal population. No raw archive material committed.

`src/collect/attribution.ts` qualifies caller-supplied same-post or same-thread address references and timestamped account evidence. Reuses `isMint`, validates the decoded public-key length, ignores future evidence, abstains on conflicting references, and rejects absent/invalid latest account reads. Direct vs thread attribution remains explicit. Ticker/name alone is unresolved; the brief's dominance heuristic is deferred, not discarded. No post extraction, thread provenance authentication, confidence calibration, narrative grouping, provider request or integration. The gate depends on honest reference binding and timestamps supplied by callers; synthetic accounts are not live identities.

Observed on Node 22.24.0: build and CLI typecheck PASS, 141/141 tests in 18 files, including 13 new synthetic attribution cases. The earlier archive window algorithm itself is not covered by these TypeScript fixtures. No API calls or credentials required. Next gate: permitted real-shaped post/thread evidence, explicit reference binding and labeled ambiguity cases before connecting to existing counts observation; avoid new storage/runtime or paid collection before consumer and scope are established.

### X3-A — Token-2022 parity (2026-12-15)

The existing structural `isMint` gate already covers legacy SPL Token and Token-2022. Five additional synthetic attribution tests exercise base mints, supported mint-only TLV layouts, holding accounts/multisig, malformed/account-only/unsupported extensions, and the same conflict/time rules. No duplicate validator introduced. Build, CLI check and 146/146 tests in 18 files PASS. The independent official-decoder differential in TOKEN_2022_REFERENCE.md remains open; these fixtures are not mainnet account evidence. No RPC, source acquisition or production integration.

## RF / X3 — Raw-first acquisition convergence (2026-12-15, local candidate)

Motivation: E7 retained aggregate statistics rather than original posts, preventing new attribution analysis without another acquisition. Historical raw data not found in inspected local paths; this is not proof of destruction. Apply raw-first to authorized acquisition and reuse retained evidence before paying again. Existing repository instructions carry the rule; no separate storage service.

`src/experiment/raw-response.ts` records an attempt before network I/O; captures complete successful HTTP application response bytes (after transport decompression) in a private local run directory under `~/.config/xscanner` (0700, files 0600, exclusive creation); saves status, source URL without auth parameters, timestamps, size and SHA-256; reads verified stored bytes before JSON parsing. An obvious echo of outgoing credentials, non-success HTTP, transport failure or over-limit response produces metadata only, not a purported complete body. Maximum 4 MiB of accumulated response bytes per call; 15 s timeout, redirects disabled, no automatic retries. These are local integrity checks, not authenticated provider attestation or a guarantee against all sensitive payloads. Storage write failure stops acquisition; incomplete attempts remain distinguishable. Confirm source rights and permitted retention period before live use; the explicit CLI attestation does not enforce provider rights or automatic deletion.

Applied to `compare-x.ts` (GetXAPI and official X counts), `probe-getxapi.ts`, `track-prices.ts` (DexScreener and GeckoTerminal), and `acquire-replay.ts` (CoinGecko Analyst). New live invocation requires `--raw-retention-confirmed`; existing comparison budget and replay request caps unchanged. Comparison calls now sequential to avoid a second purchase when the first capture fails. Historical price tracker retains its 4 s minimum cadence but stops on capture/provider error, including 429, rather than retrying. Derived X/price rows reference the original response. Replay Fidelity reads the new body/receipt format and still reads historical JSON receipts; no historical file migration. Subscriber WebSocket pilot stays intentionally projected under its existing permission contract; injected measureAttention dependencies still own acquisition and must qualify separately. No global migration or live run.

Verification: build and CLI typecheck PASS; 153/153 tests in 19 files, including 7 new raw-capture tests and an offline replay through the actual CLI in the existing acquisition suite. One retained RF V0.3 dataset replayed with identical parsed comparison output; compare:x dry-run confirmed zero requests. No provider calls, spend, secret retrieval, production integration, push or merge. Raw-first does not itself close X3-B, Token-2022 independent decoder or upstream data permission gaps.

## Research CLI convergence (2026-12-15, local candidate)

Observed friction: the two X acquisition commands used different credential loading, one requiring a repository-local .env at Node startup, and neither provided an independent offline social replay command. Both now reuse the same X credential resolver: explicit process environment, private shared workstation .env, or existing private repository .env (conflicting local values rejected). The diagnostic reports availability without printing values or making network requests; X and GetXAPI both missing in the three checked locations on this workstation. Missing does not prove revocation, invalidity or absence elsewhere. No secrets migrated or created; CoinGecko and TrenchScanner credential paths unchanged. New replay:x command reuses raw-response integrity checks and existing parsers for GetXAPI and official X counts; results descriptive, not point-in-time proof. Build, CLI typecheck and 160/160 tests PASS, including actual offline replay CLI fixtures for both formats. No paid request, push, production integration or new service.

## X3-B — Real post attribution after credential restoration (2026-12-15, local candidate)

Motivation: X3-A only had synthetic fixtures; the shared workstation credential (`GETXAPI_KEY`, shared-env) was restored by the operator, so the first real acquisition could run. All responses kept raw-first under `~/.config/xscanner` (0600) before any projection; raw count of provider requests: one paid GetXAPI `batch_detail` call ($0.002, nine declared post ids from the retained DexScreener profiles page) and one public DexScreener tokens call (no key, no cost). Seven posts returned, two ids not found (`2132869082420592973`, `2132840878523768960`); the DexScreener call resolved symbol and name for 21/21 mints.

Code added: `buildGetXApiBatchDetailUrl` / `parseGetXApiBatchDetail` in `src/adapters/getxapi.ts`; `src/collect/reference-extraction.ts` (base58 mint candidates, literal ticker and name matching — candidates only, never attribution); `scripts/probe-getx-posts.ts`, `scripts/probe-dexscreener-tokens.ts`, and the offline `scripts/qualify-x3b.ts` that consumes verified raw bytes only and reuses `qualifyMintAttribution`.

Observed on the nine declared (token, post) pairs: 7 pairs with post text, 0 posts containing any mint candidate, 4 pairs with literal ticker evidence, 5 with literal name evidence (both: `maxing`, `Looksmaxing`, `Doomsday`, `Tommie`; name only: `Sorex miipuvuchi`), 2 with no textual evidence; the gate abstains (`no_explicit_reference`) on all 7. No on-chain mint identity read was performed in this cycle, so a textual candidate would end `unresolved/identity_unavailable`; quote text is scanned as `same_thread` only. A social link declared in token metadata is therefore not evidence that the linked post mentions the token, and ticker/name overlap is common in real posts — the X3 rule is enforced on real data, not only on fixtures.

Verification: Node 22.24.0, build and CLI typecheck PASS, 166/166 tests in 22 files (2 adapter, 4 extraction cases added). Total spend $0.002. Sample limits: one recent profiles page, 9 links, 2 missing posts, literal case-insensitive matching without transliteration; descriptive observation, not a measured error rate, no production integration, no push or merge. Remaining gaps: on-chain identity reads, broader post sample, provider terms review for retained post text.

## X3-B — On-chain mint identity and real explicit-reference posts (2026-12-15, local candidate)

Motivation: the previous cycle had no on-chain identity read, so a textual mint candidate could only end `identity_unavailable`, and no real post contained a mint candidate. This cycle adds the identity read and real explicit-reference posts, all raw-first under `~/.config/xscanner` (0700/0600).

Solana identity: a JSON-RPC batch of 21 `getAccountInfo` calls to the public `api.mainnet-beta.solana.com` was refused with HTTP 429 (attempt and receipt kept: `solana-accounts-WcWMjy`, no body saved); single requests work. `scripts/read-mint-identities.ts` therefore issues one request per mint, sequentially (1200 ms gap), stops at the first failure without retry, and stores each receipt separately (`solana-accounts-pGAtTi`, receipts 21:29:37.712Z–21:30:02.359Z, one read timestamp per mint). No key, no billing. Derived: 21/21 accounts read; 20 owned by Token-2022 (`TokenzQd…`, 375–425 bytes, extended accounts) and 1 classic SPL (`Tokenkeg…`, 82 bytes). `isMint` accepts 21/21 — the first real-account check of the structural validator, which had only synthetic fixtures.

Code: `captureRawRequest` extends the raw-first module to read-only POST bodies (credential echo in a body refused, attempt records method, size and request SHA-256, never the body); `src/adapters/solana-rpc.ts` builds a batch payload (validated addresses, max 100) and parses entries fail-closed (`absent`, `rejected`, or `account` with owner/executable/data from the same result); `scripts/qualify-mentions.ts` qualifies a stored advanced_search page against stored account reads. `qualify-x3b.ts` now accepts an accounts raw directory, uses each receipt's `receivedAt` as `readAtMs`, and sets the default decision time to the latest identity read.

Real explicit-reference posts: one GetXAPI `advanced_search` on the mint `EUypfCsHHLSLgAseAfBZuP3bV1aiR4CQFvnpivQEGvAu` ($0.001, raw `getx-probe-tl6bfa`, HTTP 200) returned 5 posts (has_more true), all 5 containing exactly that mint address; qualified with the 21 identity reads: 5/5 `resolved` (`same_post`), 0 unknown candidates, 0 conflicts. A second query `$MIIPVCHI` ($0.001, raw `getx-probe-mtonuX`) returned 1 post (the same id), also `resolved`. The previous declared-link sample still abstains 7/7 (`no_explicit_reference`) with identities now present.

Verification: build and CLI typecheck PASS, 171/171 tests in 23 files (3 RPC adapter cases, 2 POST capture cases added). Spend this cycle $0.002 (cumulative $0.004). Limits: identity reads postdate every post (readAt is the RPC receipt time, not the original alert time); one provider page per query (~20 max), queries were mint addresses so candidate presence is by construction; no real multi-candidate or conflicting-reference post yet. No push, merge or production integration.

## X3-B — Real ticker homonymy: one $DOOM query, five distinct mints (2026-12-15, local candidate)

Motivation: no real multi-candidate or homonym case had been exercised. One GetXAPI `advanced_search` on `$DOOM` ($0.001, raw `getx-probe-PvLU6j`, HTTP 200, has_more true) returned 13 posts. `qualify:mentions` now accepts several accounts raw directories (deduplicated by mint, decision time = latest identity receipt).

First pass against the 21 prior identity reads: 8 posts with mint candidates, 9 occurrences / 7 distinct candidates outside the identity set, 1 post with two candidates (`conflicting_references` on the first pass because identities were missing for both), 5 posts with no explicit reference. Second pass after 7 additional read-only `getAccountInfo` requests on the public RPC (`solana-accounts-PJlmB5`, 7/7 read, no key, no cost): 28 identity reads, 27 accepted by `isMint`; the remaining account (`6DQAG…QqqP`, owner `11111…`, 0 bytes) is a wallet address quoted in a post, not a mint.

Final qualification of the 13 posts: 7 `resolved` (`same_post`) spanning **5 distinct mints** for the same ticker `$DOOM` (`nLN1aj…` 3 posts, `53d6vL…`, `JDpKqR…`, `C8wAfw…`, `EeAJuj…`), 5 `no_explicit_reference`, 1 `conflicting_references` (a post that quotes both a wallet address and a mint; the gate abstains rather than guessing). Ticker-only attribution would have collapsed five real mints into one label; the gate keeps them apart and abstains where the text is ambiguous.

Verification: build and CLI typecheck PASS, 171/171 tests in 23 files. Spend this cycle $0.001 (cumulative $0.005). Limits: one provider page per query, ticker query is a single snapshot of recent posts, identity reads postdate the posts, and plain base58 wallet addresses in text act as false candidates that force abstention instead of being filtered. No push, merge or production integration.

### X3 gate — identity-proven non-mint candidates removed before conflict (2026-12-15)

Observed limit from the `$DOOM` replay: a wallet address quoted in a post acted as a candidate and forced `conflicting_references`. Rule change in `qualifyMintAttribution`: before conflict detection, each referenced address is judged by its latest identity read at or before the cutoff; a read that proves a non-mint account (wallet, program, system account) removes that address from the candidate set. Unknown, rejected, absent or equally recent contradictory reads leave the address in place, so ambiguity still fails closed. If every referenced address is proven non-mint the result stays `not_a_mint`.

Offline replay of the stored `$DOOM` page (`getx-probe-PvLU6j` + `solana-accounts-pGAtTi` + `solana-accounts-PJlmB5`, zero requests): 8 `resolved` posts spanning **6 distinct mints**, 0 conflicts, 5 `no_explicit_reference`; the post quoting a wallet and a mint resolves to the mint (`6e9F9x…`). No regression on the earlier samples: `EUypfC…` page 5/5 `resolved`, declared-link sample still 0/7 (`no_explicit_reference`). Verification: build and CLI typecheck PASS, 175/175 tests in 23 files (4 synthetic cases added for wallet removal, two mints plus wallet, all non-mint, unknown or rejected identity). No new provider call, spend unchanged at $0.005.

### X3-B — Expanded ticker homonymy sample (2026-12-15)

Three more GetXAPI `advanced_search` queries on tickers already seen in the declared-link sample, one page each ($0.001 each, $0.003 total, `has_more: true` everywhere): `$TOMMIE` (raw `getx-probe-wicEfI`, 20 posts), `$BITCAT` (`getx-probe-oiflXz`, 20 posts), `$MAXING` (`getx-probe-B3iIUI`, 20 posts). Eight mint candidates outside the previous identity set were read on-chain in one bounded sequential pass (`solana-accounts-5rZIiy`, 8/8 reads, no 429; all eight accepted by `isMint`), raising identities to 36 reads / 35 mints / 1 wallet.

Offline qualification (`qualify:mentions`, zero provider calls, re-verified by the parent): `$TOMMIE` 20/20 resolved across 3 distinct mints; `$BITCAT` 19/20 resolved across 3 mints, 1 `no_explicit_reference` (a post naming the ticker without any address); `$MAXING` 20/20 resolved across 5 distinct mints. No post in the three pages carried more than one candidate (0 conflicts) and no wallet false candidate appeared.

Consolidated over the four ticker queries (`$DOOM`, `$TOMMIE`, `$BITCAT`, `$MAXING`): 73 posts, 67 `resolved`, 6 `no_explicit_reference`, 0 conflicts, **17 distinct real mints**. Every page confirms inter-post ticker homonymy; a ticker-only attribution would merge 3 to 6 real mints per query. Spend this step $0.003, cumulative $0.008. Limits unchanged: one provider page per query, recent-posts snapshot, identity reads postdate posts, tickers chosen from the observed corpus (not a market-representative sample).

## X3-B — Review merge: mention metrics, reference oracle, point-in-time check (2026-12-15, local candidate)

Three parent-reviewed additions, all offline except two $0.001 GetXAPI probes.

**Attention metrics on stored pages.** `scripts/measure-mentions.ts` (npm `measure:mentions`) consumes stored `getx-probe-*` pages plus identity raw directories, reuses `extractMintCandidates`, `qualifyMintAttribution` and `isMint`, and writes per-mint descriptives (posts, unique authors, time range, likes total/median, median author followers, median inter-post gap) plus an alert-archive join. Over the six stored pages: 79 tweets, 72 distinct resolved posts (1 duplicate `(postId, mint)` removed), 6 `no_explicit_reference`, 18 distinct mints, 36 identities (35 mints, 1 wallet). Join with `telegram-export-04-index.json`: that file is an object `{source, page_sha256, timestamp_method, checks, rows}` with 36,065 rows, fields `id/timestamp_utc/timestamp_source/kind/signal/mints/photo_refs/page` — no ticker or name; join is exact-string on `rows[].mints[]` only; 1 of 18 mints matched (1 row). Overlap is structurally near zero: posts are from 15/12, the archive ends 14/12. Corrects the working assumption that this archive carries ticker/name columns.

**Token-2022 oracle (structural).** `tests/token-2022-reference.test.ts` implements `referenceIsMint`, written from `docs/TOKEN_2022_REFERENCE.md`, compared against `isMint` on 37 synthetic fixtures (11 accept / 26 reject, all edges: base, extended, 166 B, multisig 355, truncated TLV, trailing 0/non-zero byte, fixed sizes, unknown type, five combination rules) and on the 36 retained real accounts (receipts verified; all 35 mints are shape `18/64` + `19`, 375–425 bytes): 36/36 agreement, 0 disagreement. Caveats: the allowlist and fixed-size table are transcribed from the same enumeration as `src/measure.ts` (not independent), payloads are not semantically decoded, and the Rust `spl-token-2022` decoder differential remains open.

**Point-in-time check: rule verified, valid prospective case not produced.** The gate requires `availableAtMs <= decisionAtMs` and `readAtMs <= decisionAtMs`; it does not compare `readAtMs` against a post's `createdAtMs`, so an identity read made after a post is indistinguishable inside the gate. Probe `getx-probe-keyYWE` ($0.001, 20 posts, mint `nLN1aj…`) returned 20/20 resolved with an explicit later decision, but the newest post was 21:26:02Z, before the identity read at 21:35:09Z (0 posts after readAt). Two further probes on the same mint and on `$TOMMIE` (`getx-probe-GMwO4H`, `getx-probe-ZvkntO`, $0.002) still returned no post newer than the identity reads (newest 21:23Z at 23:22Z), so a genuinely prospective re-qualification could not be produced tonight; GetXAPI Latest pages appear to lag. Next gate: read identities, wait for newer posts, re-probe, and qualify with an explicit decision time.

Verification: build and CLI typecheck PASS, 185/185 tests in 25 files (3 metrics tests, 7 oracle tests added). Spend this step $0.003 (cumulative $0.011). Limits unchanged for the ticker sample; the reference oracle is structural only.

**Point-in-time prospective case proven (2026-12-15 23:19–23:23Z).** Follow-up to the failed attempts above. Source: DexScreener `token-profiles/latest/v1`, stored raw at `~/.config/xscanner/dex-profiles-1797376776` (28 Solana profiles, `$CIA` = `HkkuEcYRReuqqkcSgPaz5f6RCn66qo68fqThAwwfpump`). Identity read at 23:19:47.314Z (`solana-accounts-Wp0ljU`, Token-2022, 427 bytes) → probe of that mint at 23:23:25Z (`getx-probe-yCmLQl`, 3 posts) → **2 posts created after the identity read** (23:19:57Z, 23:20:16Z) plus 1 before (23:05:56Z). With an explicit decision time (23:23:35Z): 3/3 `resolved / same_post`, 1 distinct mint, 41 identity reads (39 mints, 2 wallets). Control run with the default decision (latest identity receipt, 23:19:47.314Z): 1 resolved, **2 `no_explicit_reference`** — confirms the pitfall: a reference created after the latest identity read is excluded unless the decision is passed explicitly. Rule now demonstrated end to end: identity known before post, `readAt <= decision`, `availableAt (= post createdAt) <= decision`. Spend $0.003 (the three probes above), cumulative $0.014.

## X3 gate corrections: decision default, identity provenance flag, cleanup (2026-12-16, local candidate)

- **C1 — default decision time.** `qualify:mentions`, `qualify:x3b` and `measure:mentions` now default the decision to the newest record among the search receipt and the identity receipts (`decisionSource: "latest_record"`, or `"explicit"` when a time is passed). Before, the default was the latest identity receipt alone, so a post created after that read was silently dropped as future evidence. Re-run on `getx-probe-yCmLQl`: default decision 23:23:27.388Z → **3/3 resolved** (before the fix: 1 resolved + 2 `no_explicit_reference`). The 6-page corpus is unchanged: 72 distinct resolved posts, 6 `no_explicit_reference`, 18 mints; `qualify:x3b` on the 9 declared pairs is unchanged (0 resolved, 21 identical reads).
- **C2 — identity provenance flag.** Each `resolved` result now carries `identityReadAtMs` (the read time actually used at the cutoff) and `identityKnownBeforeReference` (`readAt <= earliest reference availability of the chosen method`). Retroactive identities stay valid at decision time but are no longer indistinguishable. Verified on `getx-probe-yCmLQl`: the two posts created after the 23:19:47Z read → `true`; the 23:05:56Z post → `false`. `measure:mentions` reports `resolvedWithRetroactiveIdentity`: **72/72** on the 6-page corpus, confirming that the whole retrospective corpus rests on post-dating identity reads.
- **C3 — cleanup.** `measure-mentions.ts`: `env:NAME` alert-archive argument implemented (previously documented only), module-level mutable queue moved into `main`, stale comment removed, test indentation fixed.
- Verification: build + CLI typecheck PASS; **189/189 tests** in 25 files (4 provenance tests added). No API call, $0 spent.

## C5 — Official Rust decoder differential (2026-12-16, scratch project)

Built a throwaway Cargo project outside the repo (`/home/user/.hermes/cache/scratch/spl-token-oracle`) against `spl-token-2022` 12.0.0 and `spl-token` 9.0.0 (`no-entrypoint`, fetched once from crates.io). It decodes every retained account body in the five identity raw directories (41 accounts) with the official unpackers and compares to `isMint`: official 39 mint / 2 not_mint; **41/41 agreement, 0 disagreement**. All 38 Token-2022 mints expose the shape `["MetadataPointer", "TokenMetadata"]`; the single classic mint decodes via `spl_token::state::Mint::unpack`. First run had a false disagreement caused by passing a JSON string instead of the parsed body to `parseGetAccountInfoBatch`; re-run through `readCapturedResponse` gave 41/41. Scratch project and `official.jsonl` are outside the repo; `docs/TOKEN_2022_REFERENCE.md` status updated. Remaining: synthetic edge fixtures vs the official decoder, payload semantics.

## C5 extension — synthetic fixtures vs official decoder (2026-12-16, scratch)

Serialized the 37 synthetic fixtures of `tests/token-2022-reference.test.ts` (11 accept / 26 reject) and ran them through the scratch official oracle (`spl-token-2022` 12 `StateWithExtensions::<Mint>::unpack` + `spl-token` 9 `Mint::unpack`). Agreement 21/37. The 16 discrepancies are all one-directional: official `unpack` returns Ok where `isMint` is false (malformed TLV header/payload, trailing non-zero byte, unknown type, account-only extension on a Mint, duplicate extension, wrong fixed lengths, invalid combinations, sentinel followed by non-zero byte); four of them make `get_extension_types()` return `InvalidAccountData` after `unpack` succeeded. Zero cases where `isMint` accepts and official rejects (real accounts 41/41, synthetic accepts 11/11). Official `unpack` is structural only; `isMint` stays strictly fail-closed, no code change. Scratch artifacts: `fixtures.json`, `fixtures-official.jsonl` in `~/.hermes/cache/scratch/spl-token-oracle`. Spend $0.

## Alert-archive-driven X3 sample (2026-12-16, 01:07–01:08Z)

First sample picked from the alert archive itself instead of trending pages: the five mints with the most archive rows (`HzSce…pump` 60, `2rrg…pump` 34, `773RE…pump` 5, `3zJuf…pump` 4, `TELL…` 4; archive 36,065 rows). One RPC identity read each (`solana-accounts-5DncGs`: 4 Token-2022 + 1 classic SPL, all mints), one GetXAPI `advanced_search` per mint (5 × $0.001 = $0.005; one first attempt returned HTTP 429 — attempt kept, body absent — and succeeded on retry `getx-probe-8Q94ds`).

| Mint | Alert rows | Alert window (UTC) | X pages found | Posts | Resolved | Authors | Median likes | Identity provenance |
|---|---|---|---|---|---|---|---|---|
| `HzSce…pump` | 60 | 14/10 21:20 | `getx-probe-cKFddC` | 0 | 0 | — | — | all retroactive |
| `2rrg…pump` | 34 | 14/10 21:30 | `getx-probe-nTffsA` | 1 | 1 | 1 | 2 | retroactive |
| `3zJuf…pump` | 4 | 18/10 10:16 → 01/12 05:45 | `getx-probe-6ogJLp` | 13 | 13 | 5 | 3 | retroactive |
| `773RE…pump` | 5 | 26/11 13:08 → 01/12 00:27 | `getx-probe-8Q94ds` | 19 | 18 | 5 | 5 | retroactive |
| `TELL…` | 4 | 27/11 17:41 → 01/12 05:39 | `getx-probe-yNmgm9` | 4 | 4 | 2 | 2.5 | retroactive |

Totals: 37 posts, **36 resolved** (4 distinct mints), **1 `conflicting_references`** — post `2125998043921080417` (@HawkyTrade, 26/11) lists 20 candidate addresses in one tweet, one of them the known mint `773RE…` and 19 unknown: fails closed instead of guessing. First real multi-candidate conflict of the series. `measure:mentions` over the 5 pages: 4/4 resolved mints match the archive by exact mint, 47 alert rows linked; 36/36 resolved posts rest on retroactive identities (posts Oct–Nov, reads 16/12). Alert volume does not track X mentions here: the two heaviest alert mints (60 and 34) yield 0 and 1 post, while the three lighter ones yield 19, 13, 4. Timelines: `773RE…` posts start 1 minute before its first alert (26/11 13:07 vs 13:08) and stop 2 days before the last alert; `3zJuf…` and `TELL…` post windows sit inside their alert windows. Limits: one Latest page per mint (has_more true on all four non-empty pages), five mints only, retroactive identity reads, no claim of causality. Spend $0.005, cumulative $0.019.

## Alert-archive sample — pagination follow-up (2026-12-16, 01:12Z)

`probe:getxapi` now accepts an explicit `--cursor <next_cursor>` (one extra page per call, no automatic loop). Followed the `next_cursor` of the four non-empty alert-archive pages (`2rrg…`, `773RE…`, `3zJuf…`, `TELL…`): each second page returned **0 posts and has_more=false** (`getx-probe-CBDfZX`, `getx-probe-XFjhq4`, `getx-probe-uEQbQn`, `getx-probe-fULAwW`). The provider's `has_more=true` on the first page therefore does not imply more posts for these mint queries: single-page truncation does not explain the alert-volume inversion (`HzSce…` 60 alerts → 0 posts, `2rrg…` 34 → 1) — those results are the full retrieved sets. Spend $0.004, cumulative $0.023.

## Ticker ambiguity in the resolved corpus (2026-12-16) — basis for keeping the dominance rule deferred

Per-ticker pages of the 4-ticker homonymy sample, resolved posts grouped by mint:

| Ticker page | Resolved posts | Distinct mints | Posts per mint (desc) | Largest-mint share |
|---|---|---|---|---|
| `$DOOM` (`getx-probe-PvLU6j`) | 8 | 6 | 3, 1, 1, 1, 1, 1 | 37.5% |
| `$TOMMIE` (`getx-probe-wicEfI`) | 20 | 3 | 10, 8, 2 | 50.0% |
| `$BITCAT` (`getx-probe-oiflXz`) | 19 | 3 | 17, 1, 1 | 89.5% |
| `$MAXING` (`getx-probe-B3iIUI`) | 20 | 5 | 12, 5, 1, 1, 1 | 60.0% |

Total: 67 resolved posts over **17 distinct mints** for 4 tickers. Within a single page fetched at one time, a ticker maps to 3–6 distinct mints; a "majority mint wins" rule would misattribute between 10.5% (`$BITCAT`) and 62.5% (`$DOOM`) of the posts that carry an explicit contract address, and ticker-only posts (no address in the text) have no ground truth to measure against at all. Policy unchanged: ticker or name alone ⇒ abstain, dominance rule stays deferred. Zero spend.

## Codex review findings applied (2026-12-16)

Codex reviewed commit `9f796f8` of PR #12 and left 5 findings; all five were verified and fixed in code (no spend, offline only). Tests 189 → 194.

1. **P1 mixed identity reads (attribution.ts).** Equally recent reads for one address that disagree (one mint account, one non-mint) returned `not_mint` and removed the candidate. Now mixed reads are `unknown` (fail-closed): a lone contradictory address gives `identity_unavailable`, and with another address it stays in the set so `conflicting_references` is returned. Same rule in the final `resolved` check (mixed → `identity_unavailable`, all non-mint → `not_a_mint`).
2. **P2 reference provenance (attribution.ts).** `method` and the earliest reference were taken from all references, including a proven non-mint candidate's. Now only references with `r.mint === mint` are used for method, earliest time, and `identityKnownBeforeReference`.
3. **P2 disambiguation availability (attribution.ts).** When resolving required proving another candidate non-mint, `availableAtMs` ignored that read's time. Now `availableAtMs = max(first own reference, own identity read, latest reads of excluded candidates)`.
4. **P2 repeated identity reads (qualify-mentions.ts, measure-mentions.ts).** First-occurrence dedupe by mint discarded later reads of the same mint (directory order changed results). Dedupe removed; all reads are kept and the gate selects the latest at or before the decision cutoff.
5. **P1 credential-bearing RPC paths (raw-response.ts, read-mint-identities.ts).** A `https://rpc.example/v2/<credential>` endpoint passed URL validation and was persisted in attempts/receipts/requests.json. Added `assertCredentialFreeRpcUrl`: https only, no userinfo, no query/hash, root path only; the accounts probe uses it. Providers that embed credentials in the path are now rejected for raw-first RPC reads.

Regression on the stored pages after the fixes: `qualify:mentions` on `getx-probe-yCmLQl` still 3/3 resolved; `measure:mentions` on the 6-page corpus still 79 tweets / 72 resolved / 18 mints / 1 alert match.
