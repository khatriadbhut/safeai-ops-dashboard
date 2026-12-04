# Morning operations

Thirty days, eight services, ten minutes: **does anything need me today, and why?**

## Run

With Node.js ≥20, run `npm start`, then open **http://127.0.0.1:3000**. No install, build, account or environment file. Optional `PORT` changes the loopback port. Verified with Node 22.22.3.

## Test

`npm test` runs the dependency-free data, API and frontend unit tests.

Optional `npm run check:ui` runs headless Chromium checks when Playwright is locally resolvable; otherwise it prints setup instructions and exits successfully. To enable it, install Playwright locally (`npm install --no-save --package-lock=false playwright`) and run `npx playwright install chromium`. The script uses installed Chrome if downloaded Chromium is absent. Screenshots go to `.codex-runs/shots/`.

## What the page answers

The headline identifies **search getting worse**, since **21 Oct**, with before/after errors and latency. It always describes the latest week in the data, ending 30 Oct 2026. The ring shows each service's selected-period value and latest status; select a segment or headline name to inspect a service, and its centre to return.

Find matches service or region; `/` focuses it and Escape clears it. The three numbers switch the ring and chart metric; below 520 px they stack as rows. Drag the chart's band or handles to change the inclusive period; arrows move it, Shift+arrows resize, Home/End jump. Reset immediately returns the band to the dataset's last seven days. The URL preserves filters, service, metric and dates; Back/Forward restores them. Open the footer for every source note.

Error rate is errors / requests. Period p95 is the **request-weighted mean of reported daily p95s**, not a combined percentile. An alert needs ≥1.5× and +0.2 percentage points in errors, or ≥1.3× and +50 ms in p95, across windows with at least four reported days each. Daily threshold dots compare with the service's first-fourteen-day median. Spend/day sums each service's average over reported cost days; an unavailable service stays unknown. Short, single-line chips show only the change. One visible ◆ coverage note beneath the numbers names the service, date and available-day count: a missing row says “no data”; a missing value names “p95” or “spend figure” and its metric's comparison. Coverage details are readable without hovering. A full preceding calendar window is required for comparison.

## Code map

- `src/server.js` — loopback HTTP server, validation, static files; `/api/view`, `/api/services`, `/api/usage`, `/api/issues`, `/api/health`.
- `src/data/clean.js` — immutable cleaning, quarantine, notes and the explicit issue-action map.
- `src/data/dates.js` — UTC calendar validation and arithmetic.
- `src/data/metrics.js` — thresholds, period windows, service/fleet metrics, latest headline and stable ring order.
- `public/index.html` — page structure and inline ring favicon.
- `public/styles.css` — literal v3 tokens, light/dark themes and responsive layout.
- `public/js/main.js` — orchestration and refresh debounce.
- `public/js/state.js` — the sole URL/state owner and history restoration.
- `public/js/api.js` — abortable view requests and stale-response protection.
- `public/js/format.js` — display formatting and safe DOM constructors.
- `public/js/ring.js` — stable service segments and keyboard selection.
- `public/js/brief.js` — scope, latest headline, reasons and error recovery.
- `public/js/numbers.js` — metric tabs, values and comparison chips.
- `public/js/chart.js` — persistent SVG, geometry, range interactions and crosshair notes.
- `public/js/footer.js` — all six source issues and actions.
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

Claude orchestrated and wrote the specs/decisions; Codex gpt-6.1-sol wrote the code; gpt-6-astra and a Claude agent reviewed; the owner made UI calls. The final revision implements review resolutions D36 and D42–D45, with browser checks under D37. No application dependencies were added.

## What I'd change

Validate these thresholds with an operations lead against longer, incident-labelled history, including how partial coverage should affect confidence.
