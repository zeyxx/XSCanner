# XSCanner — Decisions

## D-001: Language — TypeScript (Node)

**Date:** 2026-11-05
**Status:** Accepted local language choice; not a TrenchScanner/TokenSage upstream interface approval

### Decision
TypeScript (Node.js) for the entire XSCanner codebase.

### Rationale
1. **Integration with TrenchScanner and TokenSage** — TrenchScanner uses TypeScript/Node; TokenSage uses Python/FastAPI. Their existing integration is **HTTP/JSON** with an asynchronous prefetch and persisted results, not shared TypeScript imports. TypeScript fits XSCanner's TrenchScanner-facing adapter and tooling, while the service boundary remains language-neutral.
2. **Official Solana tooling** — `@pump-fun/pump-sdk`, `@solana/web3.js`, DexScreener/Jupiter clients are all TypeScript-first.
3. **Ship speed** — the user wants vertical completeness fast. TypeScript has mature HTTP, websocket, and testing tooling (vitest).
4. **Stats work** — MinHash, Poisson, EWMA can be done with npm packages (`datasketch`-equivalent, `simple-statistics`). Not as rich as Python/scipy, but sufficient for v1.

### Trade-offs
- Python would be better for advanced stats (Hawkes process, clustering). Deferred to a Python notebook for research track (Milestone 9).
- Rust would be faster but heavier to iterate and GCR won't contribute.

**Evidence correction (2026-11-22):** The original D-001 justification incorrectly described TokenSage as TypeScript. Correcting this factual premise does not revoke the accepted language choice, or authorize an SDK import into TokenSage. Source of truth: the upstream repositories' current code and API contracts.

### Consequences
- All domain logic in TypeScript. Pure functions where possible (FCIS).
- Research/analysis notebooks in Python (separate, not in the main codebase).

## D-002: Scoring parameters live next to the score

**Date:** 2026-11-06
**Status:** Accepted **local design intent** (not implemented or ratified upstream)

### Decision
When scoring is implemented, thresholds should live in one object, `SCORING_CONFIG`, next to the metrics. The current experimental branch has **no such score or config**.
Runtime (port, pool, secrets) stays in the environment.
Provider API bounds stay in the adapter that calls that provider.

### Rationale
Same split as TrenchScanner: domain cuts next to the code that reads them, env for runtime.
GUIDELINE asks for score version and a config hash. One object can be hashed later.
A single dump file mixed those three kinds and could not be hashed cleanly.

### Consequences
Do not add port, pool, or X API limits to `SCORING_CONFIG`.
Do not edit TrenchScanner or TokenSage to share this file. Copy the idea, not the code.

## D-003: X3 attribution gate — explicit reference only, fail-closed ambiguity

**Date:** 2026-12-15 (review fixes 2026-12-16)
**Status:** Accepted local design rule; offline candidate, not merged upstream

### Decision
A post is attributed to a mint only via an explicit reference (address in the same post or same thread, `method` recorded) to an address whose identity read at or before the decision cutoff proves it is a mint. Ticker or name alone never attributes; extra addresses in the same post keep ambiguity. Equally recent identity reads that disagree (mint and non-mint) are `unknown`, not `not_mint`: a lone contradictory address is `identity_unavailable`, and alongside another candidate it yields `conflicting_references`. `method` and the earliest reference come only from references to the resolved mint. The dominance heuristic remains deferred.

### Rationale
Measured homonymy justifies it: per-ticker pages resolved to 3–6 distinct mints each (17 mints for 4 tickers), so a majority-mint rule would misattribute 10.5%–62.5% of address-bearing posts; the alert-corpus homonymy analysis (15/12/2026) found ~20% of alerts coexisting with another same-ticker+name address within the previous 24h. A withheld attribution is cheaper than a wrong one, and an unknown address stays in the candidate set so ambiguity fails closed.

### Trade-offs
- Recall loss: ticker-only or name-only mentions are never attributed.
- Unknown candidates block resolution until identities are read (each read is a free RPC call, but batch JSON-RPC is refused by the public RPC → sequential reads).
- Contradictory reads at one instant resolve to no attribution rather than picking one.

### Consequences
`src/collect/attribution.ts` is the single gate; all scripts (`qualify:mentions`, `qualify:x3b`, `measure:mentions`) consume it. Never add a shortcut that drops unknown candidates; never infer a mint from a label. If a dominance rule is ever proposed, it must cite measured error rates on resolved corpora, not intuition.

## D-004: Raw-first acquisition and credential-free endpoints

**Date:** 2026-12-15
**Status:** Accepted rule; applied to the HTTP paths in this repo

### Decision
Every API or chain response is persisted byte-for-byte (plus receipt: URL, status, timestamps, SHA-256, mode 0600 in a private directory) before any parsing or derivative file. Derived files cite the raw directory and hash. Authentication material never appears in receipts, attempts, request maps, logs, or request bodies. RPC endpoints used for raw-first reads must be credential-free https with a root path only (`assertCredentialFreeRpcUrl`); credential-in-path or query-bearing endpoints are rejected before anything is stored. Error response bodies are not retained when they may echo secrets.

### Rationale
A paid acquisition (E7 on 14/11) kept only aggregates and the raw posts were lost; a later scientific question could not be answered without paying again. Keeping raw bytes makes replay and re-analysis free, and a hash lets any derivative be audited against its source. Credential-in-path URLs (e.g. `…/v2/<token>`) would be written into those same receipts and request maps.

### Trade-offs
- Storage grows under `~/.config/xscanner/` and must be kept out of the repository (it is; gitignored, 0600/0700).
- Purge/retention automation is not implemented yet.
- Providers that require a key in the URL path cannot be used for raw-first RPC reads; a header-based auth path would need an explicit, audited exception.
- Provider terms (X/GetXAPI) still bound what may be retained and for how long.

### Consequences
New adapters must call `captureRawRequest`/`captureRawResponse` (never `fetch` directly in scripts). Tests assert byte-exact replay, hash re-verification, and refusal of credential echoes.

## D-005: Time semantics of the attribution gate

**Date:** 2026-12-16
**Status:** Accepted; implemented and tested

### Decision
Each reference carries `availableAtMs` (post creation); each identity read carries `readAtMs` (RPC receipt time). A resolved result reports `availableAtMs = max(earliest qualifying reference to the mint, identity read used, reads that excluded other candidates)`, `identityReadAtMs` (the read used), and `identityKnownBeforeReference = readAt <= earliest reference of the chosen method`. Default decision time is the newest record among the search receipt and identity receipts (`decisionSource: "latest_record"`); an explicit time can always be passed. Repeated reads of the same mint are all kept so the gate can pick the latest read at or before the cutoff.

### Rationale
The prospective case on 15/12 (identity read 23:19:47Z, two posts at 23:19:57Z and 23:20:16Z) showed the old default (latest identity receipt only) silently dropped newer posts as `no_explicit_reference`. The gate never compared `readAt` with the post's creation, so retroactive identity reads were indistinguishable; and resolution that depended on excluding another candidate became possible later than it was reported. Each of these was observable and fixed; the provenance flag keeps the retroactive cases visible (72/72 on the 6-page corpus, 36/36 on the alert sample).

### Trade-offs
- Default decision is the latest evidence instant, not "now": results stay reproducible from files, but a caller wanting evaluation at another instant must pass `decisionIso`.
- Backfilling an identity makes attribution valid at decision time but marked `identityKnownBeforeReference: false`; downstream products must decide whether they accept retroactive evidence.

### Consequences
Tests cover: default decision including the search receipt; provenance flag true/false; disambiguation read time in `availableAtMs`; repeated reads without first-occurrence dedupe; JSON outputs expose `decisionAt` and `decisionSource`.
