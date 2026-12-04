# Review and verification — final revision (D45)

Updated 5 December 2026 with Node 22.22.3. This revision implements the accepted findings in D36 and D42–D45.

## Automated checks

`npm test`: **112 passed, zero failed, zero skipped** (76 top-level tests, including nested data/HTTP cases). The suite requires no test dependencies.

Coverage includes immutable cleaning, duplicate/conflicting records, unknown versus zero costs, available-day comparisons, the four-day assessment minimum, weighted daily p95, daily median onset, exact service ∩ search, inclusive dates, static-file boundaries and the `/api/view` contract. Frontend tests cover formatting, URL/history state, chart geometry and stale-response protection even when transport ignores abort.

D45 adds API and frontend regressions for the default web-gateway gap, auth-api during 15–21 Oct and missing spend. Notes carry `{service, date, metric|null, observed, expected}`. A missing row produces one metric-neutral record; a missing value names only the affected metric and uses that window's observation count. Reset tests cover synchronous state publication, the dataset's last seven days, short datasets and year boundaries.

The accepted fixture remains 239 of 241 rows, six issues, 44,229,319 requests, 167,518 errors and $16,713.25 reported spend. The supplied source data is unchanged.

## Browser verification

`npm run check:ui`: **13/13 groups passed before this final revision**, run by the Lead on macOS, Chromium headless, as recorded in D45. Browser checks have run; the earlier claim that none ran is obsolete.

The current script contains **14 groups**. D45 adds a Reset group that holds the API response, checks that the band already matches the default geometry and dates, then releases the response and checks the band again. The responsive coverage group also checks auth-api's metric-specific note during 15–21 Oct alongside the default web-gateway note. These added assertions await the Lead's run outside the Builder sandbox; a 14/14 result is not claimed here.

The checks cover headline and ring order/values, switching services in one click, filtering, metric/history restoration, persistent keyboard range focus, response ordering, short chips and shared coverage notes, stacked number rows below 520 px, intact reason pairs, tooltip placement, no-match recovery, six footer issues, overflow and console output. Layout checks include 320/360/375/519/520/960/1440 px; screenshot checks cover desktop/mobile in light/dark. Screenshots are written to `.codex-runs/shots/`.

Playwright remains optional for ordinary runs. If it cannot be resolved, the script prints the documented SKIPPED setup message and exits successfully; launch or assertion failures exit nonzero. A skipped run does not count as browser sign-off.

## Review resolutions

| Decision | Final behavior |
| --- | --- |
| D36 | Chart SVG/slider and controls retain their nodes; range changes move immediately and debounce requests. The server supplies comparisons, coverage and thresholds. Cleaning uses one issue-action map. Named metric helpers share `THRESHOLDS`; `/api/overview` is removed. ES modules separate state, transport and rendering; the favicon is inline. |
| D42 | Selection keeps all services available for one-click switching; typed filters dim unmatched services. Tooltips use the farther vertical edge. Reason values keep their units together. No-match has its own scope, unavailable values, no chips and an empty chart. |
| D43 | Chips show only the change. One visible ◆ coverage line beneath the numbers explains gaps, with no hover required. This supersedes D42's intermediate gap text in chips. |
| D44 | Below 520 px metric tabs stack as full-width rows with fitting values/chips, a selected left rule and four-arrow keyboard navigation. Wider layouts use aligned columns. |
| D45 | Missing-value notes name p95 or spend; missing rows say “no data”. The browser formats server records. Reset resolves defaults from `dataRange`, so the band moves before the response arrives. README and this review describe the final behavior and attribute browser results to the Lead. |

Manual screen-reader and physical-device touch verification remain outside the automated checks. No commit or push was made for this revision.
