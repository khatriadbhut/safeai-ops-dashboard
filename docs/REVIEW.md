# Review and verification — UI v3

Checked on 5 December 2026 with Node 22.22.3. This version implements UX v3 and D36; it has **not received browser sign-off**.

## Automated checks

`npm test`: **105 passed, zero failed, zero skipped** (69 top-level tests, including nested data/HTTP cases). No test dependencies are required.

Coverage retains R1–R7 and D22–D24/D31–D33: immutable cleaning, duplicate/conflicting records, unknown versus zero costs, available-day comparisons, four-day assessment minimum, weighted daily p95, daily median onset, exact service ∩ search, inclusive dates and static-file boundaries. Former overview behavioral assertions now exercise `/api/view`; `/api/overview` returns 404.

New checks cover the full v3 view contract (fleet p95, stable all-service order, latest scoped headline, per-day threshold flags and note IDs, observation counts, missing service/day records and completeness), formatting, URL round trips/defaults/invalid parameters, push versus popstate, chart scales/snapping/gaps, and request ordering with controlled promises. An old response or old error is ignored even when its transport ignores abort.

The accepted fixture remains 239 of 241 rows, six issues, 44,229,319 requests, 167,518 errors and $16,713.25 reported spend. The original source file is unchanged. Module syntax checks and `git diff --check` pass.

## Browser check status

`npm run check:ui` was attempted with locally resolvable Playwright. Chromium/installed Chrome could not launch inside the macOS execution sandbox (SIGABRT / EPERM). Two attempts to request execution outside the sandbox returned **“approval request failed.”** No browser assertions ran and no v3 screenshots were produced. This is an environment failure, not a skipped or passing browser check. D37's mandatory local browser sign-off remains outstanding.

The reproducible script starts the server on a free loopback port and is ready to check:

- Default headline, eight segments in API order, full names and active values.
- Service selection/centre return, normal line, region dimming, metric changes and history restoration.
- Five delayed keyboard range movements preserving the original focused band.
- An actually arriving older response being ignored even when abort is disabled by the test transport.
- Six footer issues, no horizontal overflow at 320/375/960/1440, and no console errors/warnings.
- Desktop 1440×900 and mobile 375×812 in light/dark; screenshots at `.codex-runs/shots/{desktop,mobile,dark}.png`.

Without a resolvable Playwright package the script prints D37's exact SKIPPED setup message and exits 0; assertion or launch failures exit nonzero. No dependency or lockfile was added. Re-run **`npm run check:ui` outside the restrictive sandbox**, inspect the generated screenshots against `docs/UX.md`, and resolve any failures before sign-off.

## D36 review resolutions

1. **Range focus:** the chart SVG and slider mount once. Range changes move the band immediately and debounce the API by 150 ms. Refresh only updates presentation layers; no refresh callback calls `focus()`. Ring segments, metric tabs, brief buttons and unchanged footer controls also retain their nodes. Source and unit checks complete; real-browser focus verification pending.
2. **Browser data rules:** period/previous metrics, fleet p95, threshold flags, observation counts, coverage records, comparability and complete flags now come from `/api/view`.
3. **Issue actions:** one explicit action map supplies every issue kind; ignored `action` arguments were removed. All cleaner regressions pass.
4. **Metrics:** one exported `THRESHOLDS` drives trend, onset, daily flags and period chips. Named `periodWindows`, `serviceView`, `fleetSummary` and supporting pure functions replace the nested view helper. Improvement reasons stay chronological.
5. **Overview:** route and function removed; behavioral assertions moved to view tests, with raw out-of-dataset behavior still checked on usage.
6. **Frontend:** the monolith is replaced by ES modules for orchestration, sole state ownership, request ordering, formatting, ring, brief, numbers, chart and footer. Rendering uses DOM APIs/textContent.
7. **Favicon:** inline ring SVG data URI replaces the missing favicon request.

Decisions D38–D41 document latest versus period status, observation coverage, optional browser tooling and stable controls. No new independent reviewer or browser approval is claimed for this round.

## Remaining verification

D37 browser checks, v3 screenshot inspection, manual screen-reader testing and physical-device touch testing remain unverified. This is a local, fixed-fixture take-home, not a general ingestion system. The applicant retains responsibility for employer submission. No commit or push was made in this round.
