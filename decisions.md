# Decisions

Who decided what, and why. Newest at the bottom.
Roles: **Lead** = Claude (orchestrating, Opus 5.5) · **Builder** = Codex gpt-6.1-sol (high) ·
**Reviewer** = Codex gpt-6-astra · **Owner** = Adbhut (all UI decisions).

## D1. Stack: Node 22, zero runtime dependencies (Lead)
`node:http` server, static HTML/CSS/JS frontend with no build step, `node:test` for tests.
Why: "one command to run it" must work on a reviewer's machine first try. No `npm install`,
no bundler, nothing to break. The app is small enough that a framework adds weight, not value.
Run: `npm start`. Test: `npm test`.

## D2. Layers (Lead)
1. `src/data/clean.js`: pure. Raw records in, `{ rows, issues }` out. Never throws on bad rows.
2. `src/data/metrics.js`: pure. Clean rows in, summaries/trends/alerts out.
3. `src/server.js`: loads + cleans once at boot, serves JSON + static files. No logic in handlers
   beyond parsing query params and calling (2).
4. `public/`: the page; it only renders what the API returns.
Why: the data rules are the risky part, so they're isolated, pure and testable without a server.

## D3. Rough edges found in the data (Lead, by profiling all 241 rows)
| # | What | Rule we apply | Why |
|---|------|---------------|-----|
| R1 | Exact duplicate: payments-api 2026-10-12 appears twice | Keep one, log it | Identical rows double-count requests and cost |
| R2 | `Payments-API` on 2026-10-19 (588k req, p95 46 ms, $147) | Normalise service names (trim, lowercase). If that creates a second row for the same service+day with **different** values, quarantine the newcomer (excluded from metrics, listed in data notes) | Its numbers match web-gateway's profile (≈600k req, ≈45 ms, ≈$150), and web-gateway has no row that day. It's very likely a mislabelled web-gateway row. We don't relabel on a guess: we flag it and say what it probably is |
| R3 | web-gateway missing 2026-10-19 | Leave the gap, report it, never interpolate | Invented numbers are worse than a visible gap |
| R4 | Negative cost: search 2026-10-09 = -130.28 | Set that cost to null, keep requests/errors/p95, log it | Could be a sign error or a refund credit; we don't guess which |
| R5 | `p95_ms` null twice (media-resize 10-05, auth-api 10-15) | Keep the row, p95 = null, excluded from latency averages | Requests/errors that day are still valid |
| R6 | Weekend dips (Sat/Sun ≈ 40–50% lower traffic) | Not an anomaly. Trends compare whole 7-day windows | Comparing a Sunday to a Friday would cry wolf every Monday |
| R7 | Some costs are whole numbers (20, 38, 49) | Accept | Valid numbers, just formatted differently |
Generic guards (not seen in this file but cheap): non-numeric/negative counts, errors > requests,
bad dates, missing service name. Each becomes a logged issue, never a crash.

## D4. "Today" = the latest date in the data (2026-10-30), not the wall clock (Lead)
Why: the dataset is historical; with the wall clock the page would always look empty.

## D5. Getting-worse detection (Lead)
Compare the last 7 days with the 7 before them, per service. Flag when:
- error rate is ≥1.5× and up by ≥0.2 percentage points, or
- p95 latency is ≥1.3× and up by ≥50 ms.
Thresholds are relative to each service's own baseline, so `reports` (always ≈1 s p95) isn't
flagged just for being slow. In this data it catches `search`: error rate 0.6% → 3.6% and
p95 250 ms → 1.4 s from about 2026-10-20.
