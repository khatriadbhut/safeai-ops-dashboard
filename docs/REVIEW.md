# Review and verification — UX v4

Updated 5 December 2026. This revision implements docs/UX.md v4 and D47–D52 (including the day-picker updates received during implementation).

## Automated checks

`npm test`: **117 passed, zero failed, zero skipped** (81 top-level tests, including nested data/HTTP cases). The HTTP tests require permission to bind a loopback socket outside the Builder's restricted sandbox. No dependencies were added.

Existing cleaning, metric, API, state/history and request-ordering regressions remain. V4 adds weighted fleet daily-series checks, null spend gaps, independent per-metric ranking order and bar proportions, scoped daily threshold flags, JSON error-rate precision and reversed bottom label paths. The browser only formats server metrics; geometry and inclusive range snapping remain pure frontend functions.

The supplied source data is unchanged: 239 accepted rows from 241, six issues. Existing API routes and metric semantics remain; `/api/view` adds daily analytics and per-metric rankings.

## Browser verification

**V4 browser checks and screenshots remain unverified.** This follow-up attempted `npm run check:ui`,
but the sandbox denied binding its local server (`listen EPERM`); the escalation request failed.
The in-app browser connection also failed during setup. Previous v3 results (D46: 14/14) do not
certify this rebuild or the responsive fix.

The rewritten `npm run check:ui` contains 12 groups covering:

- Default headline, aligned before/after rows, card values, eight API-ordered arcs, reversed bottom label paths and hover disc values.
- Ring selection and arrow/Enter navigation, one-click service switching and Show all.
- Metric-card switching, descending ranking values, row selection and URL/history restoration.
- Slash/Escape shortcuts, region filters, exact-name selection and no-match recovery.
- Period presets, comparison title, Escape/outside dismissal and focus return to the pill.
- Keyboard slider movement/resizing under delayed responses, original-node focus retention and instant Reset across all three charts.
- Pointer dragging on every mini chart, exactly 30 day dots per card with every selected dot bright (including hollow missing values), edge handles, hover guide, focus ring and daily tooltips.
- All six issues, metric-aware comparison coverage and no coverage text on cards.
- Out-of-order responses, invalid-date Reset and failed-fetch Retry.
- Forbidden visible copy, a single needs-action count, one white action button and tinted text chips.
- Type weights, dark-only glass, two static blobs (also under reduced motion), overflow at 320/375/1024/1440 across default/selected/steady/no-match/month states, and desktop/mobile screenshots.
- Unexpected console warnings/errors and uncaught exceptions.

Screenshots are written to `.codex-runs/shots/desktop.png` and `mobile.png`. Playwright remains optional: the script reports SKIPPED when unavailable; a skip is not browser sign-off. Launch/assertion failures exit nonzero.

## Implementation notes

`state.js` remains the sole URL/filter/metric/range owner; `api.js` retains abort plus request-ID ordering. Ring controls, cards and each SVG slider stay mounted through refreshes. Pointer drags request after release; keyboard and preset changes debounce 150 ms. Reset updates the period pill and every band before the response arrives. Refresh keeps existing content visible.

`cards.js`, `ranking.js` and `popovers.js` replace the old numbers, shared chart and footer modules; their dead files and CSS are removed. All data is rendered with DOM constructors/textContent. Glass includes both backdrop-filter prefixes and the specified unsupported fallback. D51 supersedes D52's earlier drift direction: two static blobs (violet 16%, blue 12%, blur 120 px), with an action tint inside the violet blob. Reduced motion retains this static atmosphere. Issue details use separate lines; chips have a small corner radius and no border. Invalid-date errors offer one Reset dates button; other errors offer Retry. No web fonts, runtime dependencies, commits or pushes were added.

Responsive changes give grid children and chart containers `min-width: 0` and fluid SVG widths.
At 1024 px, each metric card has about 178 px of content width; the 40 px number token is used
on narrow desktops to accommodate latency values without wrapping. Picker handle hit areas stay
within the chart bounds. The UI check now reports offending elements and their bounding/scroll widths
to distinguish page overflow from content overflow. Browser confirmation remains pending as above.

Manual screen-reader and physical-device touch verification remain outside the automated checks.
