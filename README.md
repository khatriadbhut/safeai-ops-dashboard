# Morning operations

A small operations dashboard for the SafeAI full-stack take-home: thirty days, eight services, and one question: **does anything need attention?**

## Run

Use **Node.js 22 or newer** (verified on 22.22.3), then run from this directory:

```sh
npm start
```

Open **http://127.0.0.1:3000**. No install, build, account, or environment file is needed. An optional `PORT` environment variable changes the port. The server binds to loopback; it is intended for local review.

Run the automated data and HTTP checks with:

```sh
npm test
```

## What to try

- The first sentence identifies **search** getting worse, using the latest date in the supplied data (30 October 2026). Select its name to see its daily charts.
- Type a service or region in the filter. Escape or the clear button restores the fleet. Press `/` outside an input to focus search.
- Drag the timeline selection or either handle. With the band focused, Left/Right moves it; Shift+Left/Right changes its length. The last seven days are selected initially.
- Select Errors, p95, or Cost to sort and change the matrix shading. Services needing attention stay first.
- Open the data notes to see every issue and how it was handled. The URL preserves the filter, range, sort, and expanded service.

## Reading the numbers

The selected period controls the action count, error rate, and reported spend. The first-line **Fleet** alert always uses the latest seven days versus the preceding seven; **in view** identifies the filtered period status. These scopes are deliberately labelled separately.

Error rate is total errors divided by total requests. Period latency is a **request-weighted mean of reported daily p95 values**, not a percentile of all requests. Matrix shading compares each service against its own first-fourteen-day median, so a consistently slow service is not automatically an incident.

A service needs attention when either error rate increases at least 1.5 times and 0.2 percentage points, or latency increases at least 1.3 times and 50 ms. Both windows need at least four reported days; otherwise the service is **unassessed**. The onset date tracks the current unbroken daily run above the same thresholds against its initial median. These are transparent heuristics rather than an incident-management system.

Spend is the sum of reported costs and is labelled partial when observations are missing. Its change compares the sum of each service's average cost per reported cost day, so a missing day cannot by itself imply savings. If any service has no cost observations in either window, the fleet comparison is unavailable. A missing cost is never converted to zero. A comparison also needs a full preceding calendar window of the same length.

## Data rough edges

The original file is preserved at `data/service-usage.json`. Cleaning accepts **239 of 241 rows** and reports **six issues**:

| Source issue | Handling |
| --- | --- |
| Exact duplicate payments-api record on 12 Oct | Count once. |
| Conflicting `Payments-API` record on 19 Oct | Normalise its name, quarantine the conflicting row. Its profile suggests web-gateway, but do not relabel on a guess. |
| Missing web-gateway record on 19 Oct | Leave a visible gap; do not interpolate. |
| Negative search cost on 9 Oct | Keep the usage counts, mark cost unavailable. |
| Missing media-resize latency on 5 Oct | Retain usage and cost; exclude the missing latency. |
| Missing auth-api latency on 15 Oct | Retain usage and cost; exclude the missing latency. |

Weekend traffic dips are normal in this fixture. Default comparisons use whole weeks. Daily cells, chart gaps, coverage text, and expandable notes expose incomplete data.

## Implementation

There are no runtime dependencies or build step. `src/data/clean.js` cleans the source once at startup; `src/data/metrics.js` computes metrics in pure functions. `src/server.js` serves read-only JSON and the static frontend in `public/`. The frontend renders one `/api/view` response per filter/range change; sorting uses that same response.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/view?q=search&from=2026-10-24&to=2026-10-30` | Page data: period, comparison, histories, fleet alert, coverage, notes. |
| `GET /api/overview` | Dataset totals and latest service trends. |
| `GET /api/usage` | Clean daily records. |
| `GET /api/services` | Sorted service names. |
| `GET /api/issues` | Source-data notes and actions. |
| `GET /api/health` | Loaded dataset date, row count, and issue count. |

View, usage, and overview support `q`, inclusive `from`/`to`, and an exact `service` filter. Invalid dates, reversed ranges, and unknown services return JSON errors. View dates must fall inside the dataset. Resource totals allow ranges with no data. The fixture is a fixed, nonempty daily dataset, with one accepted record per service and date; this is not a general ingestion pipeline for arbitrary replacement schemas or multiple regions per service.

## Checks and agent use

Codex implemented the data layer, API, tests, and frontend against the written brief and UI spec. A separate agent independently reconciled the source arithmetic and 3,255 date/filter combinations. Astra reviewed the source and found misleading short-range status and missing-cost comparisons; both were corrected with regression tests. The design decisions and review resolutions are recorded in `decisions.md`.

Verification on 4 December 2026: **93 automated tests passed**. Ten browser check groups passed in headless Chrome, including keyboard and pointer date changes, URL restoration, error recovery, and no horizontal overflow at six widths from 320 to 1440 pixels. Light, dark, and mobile screenshots were inspected. See `docs/REVIEW.md` for the check scope.

## With more time

I would validate these alert thresholds with an operations lead against a longer incident-labelled history, including how they want partial coverage to affect confidence. That would make the attention signal more useful than adding more charts.
