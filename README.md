# SafeAI Operations Dashboard

**Thirty days, eight services, ten minutes: does anything need attention today, and why?**

A full-stack operations dashboard that turns daily service usage into a morning brief: deteriorating services, error rates, latency, spend, and the data-quality issues behind the numbers. Built with Node.js and vanilla JavaScript, with zero application dependencies.

**[Open the live dashboard](https://safeai-ops-dashboard-pink.vercel.app)** · [Design decisions](decisions.md) · [Verification notes](docs/REVIEW.md)

![Dashboard showing the service ring, search degradation, daily metric charts, and worst-first ranking](docs/images/dashboard.png)

## What you can explore

- **Morning brief:** search is getting worse since 21 October, with before/after error and latency figures that explain the alert.
- **Interactive service ring:** hover or focus a service to inspect its metrics; select it to drill down. Services stay in a stable status order.
- **Three metric views:** error rate, p95 latency, and spend per day, each with a daily chart. Selecting a metric updates the ring and worst-first ranking.
- **Date comparisons:** choose a preset or adjust a chart's selected period to compare it with the preceding window.
- **Service and region search:** filter the fleet and combine search with service and date selections.
- **Visible data quality:** inspect all six source-data issues and metric-specific comparison coverage. Missing values remain gaps.
- **Shareable views:** filters, selected service, metric, and dates are preserved in the URL, including browser Back/Forward.
- **Responsive controls:** keyboard-accessible interactions, mobile layouts, and a reduced-motion fallback.

The demo uses a fixed fixture covering **1–30 October 2026**. “Today” and the latest headline refer to the dataset's final day. This is a sample-data dashboard; it does not connect to live infrastructure.

## Run locally

Requires **Node.js 20 or newer**. Verified locally with Node.js 22.22.3.

```sh
git clone https://github.com/khatriadbhut/safeai-ops-dashboard.git
cd safeai-ops-dashboard
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). No dependency installation, build step, database, account, or environment file is needed to run the app.

To use another local port:

```sh
PORT=3001 npm start
```

## Deploy to Vercel through the CLI

From the project directory:

```sh
npx vercel@latest login
npx vercel@latest deploy --prod
```

On the first deployment, follow the prompts to create or link a Vercel project. Later deployments reuse the local project link stored in the ignored `.vercel/` directory.

[`vercel.json`](vercel.json) serves `public/` as static assets and rewrites `/api/*` to a single Node.js Function in [`api/index.js`](api/index.js). The function reuses the local server's request handler and bundles the JSON fixture. No deployment environment variables or build command are required.

## Tests

```sh
npm test
```

The dependency-free Node.js test suite covers cleaning, aggregation, anomaly thresholds, API validation, static-file boundaries, URL state, chart geometry, and request races.

Optional browser checks:

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
npm run check:ui
```

The browser script checks interactions, focus, responsive layouts, and console errors, and saves screenshots to `.codex-runs/shots/`. It can use installed Chrome if downloaded Chromium is absent. Without Playwright, it reports that the browser checks were skipped and exits successfully.

## API

All endpoints accept `GET` and return JSON. Invalid filters return `400`, unknown routes return `404`, and unsupported methods return `405`.

| Endpoint | Response |
| --- | --- |
| `/api/view` | Complete dashboard view: summaries, daily series, comparisons, rankings, alerts, issues, and coverage. Defaults to the latest seven days. |
| `/api/services` | Eight normalized service names in alphabetical order. |
| `/api/usage` | Clean daily records; defaults to the full fixture. |
| `/api/issues` | Six actionable source-data notes. |
| `/api/health` | Dataset status, final date, accepted row count, and issue count. |

Use `service`, `q` (service or region), `from`, and `to` on `/api/view` and `/api/usage`. Dates use `YYYY-MM-DD` and are inclusive; `/api/view` requires dates within the fixture's range.

```sh
curl 'http://127.0.0.1:3000/api/view?service=search&from=2026-10-24&to=2026-10-30'
```

## How the numbers work

- **Error rate:** total errors divided by total requests.
- **Period p95:** the request-weighted mean of reported daily p95 values. Daily aggregates do not contain enough information to calculate a combined percentile.
- **Spend per day:** the sum of each service's average over its reported cost days. Missing daily spend produces a chart gap.
- **Service status:** explicit relative and absolute thresholds compare windows with at least four reported days. Default comparisons use whole seven-day windows to account for weekend traffic dips.
- **Latest alert:** remains anchored to 30 October even when a historical period is selected; selected-period totals and status follow the chosen dates.

Cleaning, aggregation, thresholds, coverage, and ranking values come from the server. The frontend owns presentation and URL state. Exact thresholds and rationale are documented in [decisions.md](decisions.md).

## Data-quality decisions

Cleaning retains **239 of 241 source rows** and reports **six issues**. The supplied nonempty daily fixture assumes one accepted row per service/date and one region per service.

| Rule | Source issue | Handling |
| --- | --- | --- |
| R1 | Duplicate payments-api record on 12 October | Count once and retain a note. |
| R2 | Conflicting `Payments-API` record on 19 October | Normalize the name and quarantine the later row. Suggest web-gateway as a possible source without relabeling it. |
| R3 | Missing web-gateway record on 19 October | Leave a chart gap and report coverage; never interpolate. |
| R4 | Negative search cost on 9 October | Set only the cost to null; retain usage and latency. |
| R5 | Missing media-resize p95 on 5 October and auth-api p95 on 15 October | Retain both records; exclude unavailable latency from that metric. |
| R6 | Weekend traffic dips | Treat as normal; use whole-week default comparisons. |
| R7 | Whole-number costs | Accept as valid numeric values. |

## Project structure

| Path | Responsibility |
| --- | --- |
| `src/server.js` | Shared request handler, API validation, safe local static-file serving, and local HTTP server. |
| `src/data/clean.js` | Immutable cleaning, quarantine, source notes, and issue actions. |
| `src/data/dates.js` | UTC calendar validation and date arithmetic. |
| `src/data/metrics.js` | Aggregation, comparisons, thresholds, coverage, and rankings. |
| `public/` | HTML, CSS, and browser modules for the ring, brief, cards, ranking, and popovers. |
| `public/js/state.js` | URL state and browser-history restoration. |
| `public/js/api.js` | Abortable requests and protection against stale responses. |
| `api/index.js` | Vercel Function entry point. |
| `data/service-usage.json` | Unchanged supplied fixture. |
| `test/` | Data, metrics, API, and frontend unit tests. |
| `scripts/check-ui.mjs` | Optional real-browser checks and screenshots. |

See the [project brief](docs/BRIEF.md), [UX specification](docs/UX.md), [design decisions](decisions.md), and [verification notes](docs/REVIEW.md) for more detail.

## Coding-agent workflow

Claude orchestrated and wrote the specifications and decisions; Codex gpt-6.1-sol wrote the original code; gpt-6-astra and a Claude agent reviewed it. The owner made the UI decisions. The current frontend follows UX v4, with implementation history recorded in `decisions.md`.

## Next improvement

Validate the alert thresholds with an operations lead against a longer, incident-labeled history, including how partial coverage should affect confidence.
