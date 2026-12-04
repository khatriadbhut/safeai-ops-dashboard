# Morning operations

Thirty days, eight services, ten minutes: **does anything need me today, and why?**

## Run

With Node.js ≥20, run `npm start`, then open **http://127.0.0.1:3000**. No install, build, account or environment file. Optional `PORT` changes the loopback port. Verified with Node 22.22.3.

## Test

`npm test` runs the dependency-free data, API and frontend unit tests.

Optional `npm run check:ui` runs headless Chromium checks when Playwright is locally resolvable; otherwise it prints setup instructions and exits successfully. To enable it, install Playwright locally (`npm install --no-save --package-lock=false playwright`) and run `npx playwright install chromium`. The script uses installed Chrome if downloaded Chromium is absent. Screenshots go to `.codex-runs/shots/`.

## What the page answers

A dark glass dashboard identifies **search getting worse since 21 Oct**, with aligned before/after errors and latency. The ring shows eight services in stable status order; hover or focus an arc for its metric in the frosted disc, or select it to inspect that service. The headline always describes the latest week ending 30 Oct 2026.

Three metric cards show error rate, p95 latency and spend/day, each with a daily mini chart and pickable day dots. Selecting a card changes the ring values and the descending **Worst first** ranking; ranking rows select a service. Find matches service or region (`/` focuses, Escape clears). The period pill offers presets and Reset; drag any chart or use its keyboard slider (arrows move, Shift resizes the end, Alt resizes the start, Home/End jump). Reset moves all bands immediately. The top-bar ◆ popover lists all six issues and metric-specific comparison coverage. The URL preserves filters, service, metric and dates, including Back/Forward.

Error rate is errors / requests. Period p95 is the **request-weighted mean of reported daily p95s**, not a combined percentile. D5 thresholds compare service windows with at least four reported days. Spend/day sums each service's average over reported cost days; missing daily spend leaves a chart gap. Aggregations, thresholds, coverage and ranking values come from the server.

## Code map

- `src/server.js` — loopback HTTP server, validation, static files; `/api/view`, `/api/services`, `/api/usage`, `/api/issues`, `/api/health`.
- `src/data/clean.js` — immutable cleaning, quarantine, notes and the explicit issue-action map.
- `src/data/dates.js` — UTC calendar validation and arithmetic.
- `src/data/metrics.js` — thresholds, period windows, service/fleet metrics, latest headline and stable ring order.
- `public/index.html` — page structure and inline ring favicon.
- `public/styles.css` — v4 dark glass, gradient atmosphere, motion fallback and responsive layout.
- `public/js/main.js` — orchestration and refresh debounce.
- `public/js/state.js` — the sole URL/state owner and history restoration.
- `public/js/api.js` — abortable view requests and stale-response protection.
- `public/js/format.js` — display formatting and safe DOM constructors.
- `public/js/ring.js` — thin arcs, upright curved labels, metric disc and keyboard selection.
- `public/js/brief.js` — latest headline, aligned reason rows and error recovery.
- `public/js/cards.js` — metric cards, persistent mini charts, tooltips and range sliders.
- `public/js/ranking.js` — server-sorted service values and proportional bars.
- `public/js/popovers.js` — period presets, all six issues, coverage and accessible dismissal.
- `test/clean.test.js` — R1–R7 and malformed-input regressions.
- `test/metrics.test.js` — aggregation, thresholds, onset, coverage and unknown costs.
- `test/api.test.js` — HTTP behavior, boundaries and the full view contract.
- `test/frontend.test.js` — formatting, URL state, chart geometry and controlled request races.
- `scripts/check-ui.mjs` — optional real-browser checks and screenshots.
- `data/service-usage.json` — the unchanged supplied fixture.

## Data rough edges

Cleaning retains **239 of 241 rows** and reports **six issues**. This take-home assumes the supplied nonempty daily fixture, one accepted row per service/date and one region per service.

| Rule | Rough edge | What we did |
| --- | --- | --- |
| R1 | Duplicate payments-api, 12 Oct | Count once; retain a note. |
| R2 | Conflicting `Payments-API`, 19 Oct | Normalise names, quarantine the later row; suggest web-gateway without relabelling. |
| R3 | Missing web-gateway, 19 Oct | Leave a chart gap; report coverage, never interpolate. |
| R4 | Negative search cost, 9 Oct | Null cost only; retain usage and latency. |
| R5 | Missing media-resize p95, 5 Oct; auth-api p95, 15 Oct | Keep both rows; exclude only unavailable latency. |
| R6 | Weekend traffic dips | Treat as normal; default comparisons use whole seven-day windows. |
| R7 | Whole-number costs | Accept as valid numbers. |

See [decisions.md](decisions.md) for the rules and [docs/REVIEW.md](docs/REVIEW.md) for verification.

## How the coding agents were used

Claude orchestrated and wrote the specs/decisions; Codex gpt-6.1-sol wrote the code; gpt-6-astra and a Claude agent reviewed; the owner made UI calls. The current frontend follows UX v4 and D47–D52, preserving the state and request guarantees from D36/D41. No application dependencies were added.

## What I'd change

Validate these thresholds with an operations lead against longer, incident-labelled history, including how partial coverage should affect confidence.
