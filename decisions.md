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

## D6. Invalid fields and duplicate identity (Builder)
Reject rows at their first invalid identity/count/region field; counts must be safe non-negative integers and errors cannot exceed requests. Invalid optional cost/latency becomes null with a note. Missing issue dates/services are null; IDs are deterministic for the same input.
Compare the seven source fields after service normalisation, before optional-value repairs, to distinguish duplicates from conflicting rows. Keep the first valid identity/count/region row; detect gaps over the accepted rows' full date span, including service boundaries. This avoids fabricated counts and hidden repairs.

## D7. Probable service matching (Builder)
Among other services missing that date, choose the closest median requests/p95/cost profile by mean squared relative distance, scaled per field by max(candidate, median, 1); ignore unavailable dimensions, break ties alphabetically. This compares different units fairly and stays a suggestion, never a relabelling.

## D8. Trend coverage, improvement and onset (Builder)
Superseded by D22 for coverage and D23 for onset; original text retained below.
Require all seven dates in both comparison windows; otherwise return steady with an insufficient-data explanation. Better uses D5's thresholds in reverse, and worse takes priority if indicators disagree; unavailable metrics do not trigger changes.
Since is the first consecutive asOf date whose rolling D5 comparison is worse, stopping at a steady/better/incomplete comparison. It describes a reproducible detection run, not a guessed incident start.

## D9. API shapes, ranges and precision (Builder)
Services, usage and issues routes return arrays; overview service entries have summary fields plus a weekOverWeek object, and alerts contain worse trend objects. Summaries use requests/errors/errorRate/costUsd/p95Ms; p95Ms is the request-weighted mean of daily p95s, not a combined percentile. Zero-request rates and unavailable latency/cost are null; an empty cost total is zero.
Ranges are inclusive and default to the dataset bounds; empty filters mean all data, service filters normalise like source names, and q searches service/region. Latest-date trends ignore the display range. JSON rounds rates to eight decimals and other fractional numbers to two; maths stays unrounded.

## D10. HTTP and static boundaries (Builder)
Validate recognised filters on every API route, return JSON errors (405 for non-GET), and permit unknown query keys for forward compatibility. Reject decoded traversal segments/backslashes and paths or symlinks outside public; missing files/routes are 404. Health reports status, asOf, cleaned row count and issue count, with no environment values.

## D11. Local server binding (Builder)
Bind the command-line server to 127.0.0.1, using PORT or 3000, and print that exact URL. This take-home runs locally; it does not need to accept connections from other machines.

## D12. Principle: nothing added without a measured need (Lead)
The dataset is 31 KB / 241 rows. No database, cache, framework, bundler or chart library unless a
measurement shows a need. Boot-time cleaning cost is measured and recorded (D21).

## D13. UI = four elements, each doing several jobs (Lead; full spec in docs/UX.md)
E1 sentence (alert + the three numbers), E2 find field (search + service filter), E3 shared timeline
(date range + comparison period), E4 service × day matrix (overview, trend, drill-down, data notes).
Why: the lead has 10 minutes; a quiet morning should take 0 clicks and a bad one 1 click. Dropdowns,
date pickers, KPI cards, chart sections and a data-quality panel were removed and their jobs folded
into the four elements (table in docs/UX.md).

## D14. The three numbers (Lead)
Services needing action · error rate · spend, for the selected period vs the same-length period
before it. Default period = last 7 days, which makes it week-over-week and cancels the weekend dip (R6).

## D15. Matrix shading is relative to each service's own normal (Lead)
Cell shade = the day's value vs that service's first-14-day median. A fixed scale would paint
`reports` (always ~1 s p95) red every day and hide the real regression in `search`.

## D16. Visual + charts (Lead)
OS light/dark, greys + one red scale + one amber, tabular figures, no cards/shadows. Hand-written
inline SVG (D6). Filter state in the URL query string so a link reproduces the view.

## D17. Reuse the owner's ring for loading and fleet status (Owner asked, Lead decided where)
One 14 px ring + 1–3 words: spins while loading, then stops and shows one segment per service
(grey steady / red needs action) at the start of the summary sentence; clicking a red segment
focuses that service. Not used anywhere else: no other waits or states exist on this page.

## D18. Design review by a Claude agent, all 8 changes accepted (Lead)
Filter = the find field's text, and every number follows the visible rows; period drawn as a
handled band with a caption; alert line anchored "as of" the latest date while the numbers line
follows the period; coverage stated when days/values are missing (rates on available days, spend as
per-day average, so web-gateway's missing 19 Oct can't fake a drop); `<details>` issue list instead
of a pulse; one tab stop per row; pointer events + touch-action on the axis only; sortable headers
with flagged rows pinned. One deviation from the reviewer: a window with a gap is still compared
(with the coverage stated) instead of marked "can't compare", because rates and per-day averages
stay valid with 6 of 7 days.

## D19. Agent orchestration: only the agents the work needs (Owner asked, Lead designed)
| Step | Agent | Job |
|---|---|---|
| 1 | GPT-6.1 Sol (Codex, high) | Phase 1: data cleaning, API, tests |
| 2 | GPT-6 Astra (Codex, medium, read-only) | Short review of phase 1 against decisions.md |
| 3 | GPT-6.1 Sol | Phase 2: Astra fixes, API for the UX spec, frontend |
| 4a | Claude Opus subagent | Real-browser check of the page against docs/UX.md |
| 4b | GPT-6 Astra | Final code review (correctness, one-command run, no secrets) |
| 5 | GPT-6.1 Sol | Phase 3: fixes from 4a/4b, README |
Lead (Claude) writes specs and decisions, verifies every output, and commits. All code is written by
Codex. Builds run one at a time (two builders in one small repo would conflict); only reviews run
in parallel. Reviewers get file paths and a word limit, not chat history, to keep tokens low.

## D20. Every decision is logged here, by whoever makes it (Owner)
Builder and reviewers are told to append their own decisions; the Lead merges reviewer advice and
records accept/reject with the reason.

## D21. Measured: cleaning costs ~6 ms at boot (Lead)
`cleanRecords` on the real file: 6.2 ms, 241 rows in, 239 out, 6 issues. Load + clean once at boot,
hold in memory, compute per request. No cache, database or precomputation: nothing to optimise (D12).

## D22. Builder's D8 conflicts with D18 on gaps, D18 wins (Lead)
Phase 1 returns "steady, insufficient data" when either 7-day window misses a day, which silently
drops web-gateway from trend checks for two weeks after 19 Oct. Changed in phase 2: compare on the
days that exist (rates, request-weighted p95, per-day cost) and report coverage, e.g. 6 of 7 days.
Only a window with fewer than 4 days of data counts as insufficient.

## D23. "Since" means when it started, not when the detector first fired (Lead)
Phase 1's `since` = 23 Oct (first day a rolling 7-vs-7 comparison went "worse"). An ops lead reads
"since" as "when did it start". Phase 2: onset = first day of the current unbroken run where the
daily error rate or p95 passes both D5 thresholds (ratio and absolute) vs the service's first-14-day
median. (Absolute threshold added after review D26: ratio alone backdates onsets near a zero baseline.) For search: 21 Oct.

## D24. Alert reasons in numbers, not rule text (Lead)
"Error rate rose enough to cross both thresholds" says nothing to an ops lead. Reasons become
"errors 0.84% → 2.70%" / "p95 336 ms → 1.1 s". Rule text stays in this file, not on the page.

## D25. One view endpoint for the page (Lead-decided, Builder-implemented)
`GET /api/view?q=&from=&to=` returns everything the page renders (alerts, summary, per-service period
and daily rows, issues) in one response. The resource endpoints (/api/services, /api/usage,
/api/issues, /api/overview) stay for raw access. Why: the page stays a pure render of one response,
one request per change, and all the maths lives in tested server code, not the browser.

## D26. Review 1 (GPT-6 Astra) outcome (Lead)
- `/api/overview` ignored `q` while `/api/usage` honoured it, so totals could disagree with visible rows.
  Accepted: overview takes `q` too (my phase 1 spec had left it out). Fixed in phase 2.
- D23 onset used the ratio only. Accepted: onset needs both D5 thresholds. D23 updated.


## D27. Daily spend denominators and coverage (Builder)
A service's cost-per-day average divides by days with a reported cost, excluding missing rows and
null costs. Fleet cost-per-day is the sum of those service averages, so a service gap cannot fake
savings. An entirely unavailable service average is null; an empty fleet is zero. Add costPerDay
to each view service's period/previous metrics so the page renders cost comparisons without
recomputing spend from daily rows. Summary coverage reports present rows versus calendar days;
the page also states previous-window gaps and missing metric values from the supplied histories.
Resource endpoints retain their existing permissive out-of-dataset ranges; the new view endpoint
rejects out-of-dataset periods as requested in D25's implementation contract.

## D28. Interaction state and source note count (Builder)
The URL stores q, from, to, sort (metric and direction), and expanded service. Text input is
coalesced over 180 ms; stale requests are cancelled. Pointer range changes request one view on
release; keyboard changes request one view per key. Sorting renders the same response locally.
Flagged services stay first in both sort directions; missing metric values sort last.
The details label uses the actual issue count: six in this dataset, including both the quarantined
conflict and the missing-day note for web-gateway. UX.md's example count of five is illustrative;
every source note remains accessible. D23's 21 Oct onset takes precedence over example dates.


## D29. Period status versus the current alert (Builder)
D25 says the summary follows both q and the period, whereas alerts always describe asOf.
Therefore service status/reasons and the action count compare the selected period with its
same-length predecessor using D5 thresholds and D22's four-day minimum. The ring and pinned rows
use that period status. The global alert keeps its last-seven-versus-previous-seven comparison.
Service onset is supplied only for a worse period status and remains the current daily run ending
at asOf (or null when no such run exists); changing the display range never backdates that run.

## D30. Resume existing work and preserve the design (Owner, Lead)
On 4 Dec the Owner requested continuing the paused take-home with multi-agent checks and final
Astra review. The existing phase-two source and original dataset were preserved. A read-only data
checker, Astra reviewer, and frontend builder worked on disjoint responsibilities; the Lead owned
metrics fixes, integration, documentation, and browser verification. This updates D19's orchestration
for this session, with no change to the four-element UI.

## D31. Missing evidence is not steady or zero (Astra, accepted by Lead)
Fewer than four available days in either window now yields status `insufficient`, with assessed and
unassessed counts in the view response. The UI states this instead of claiming all services are steady.
A selected service with no rows has unavailable spend. Fleet daily spend is unavailable if any
selected service has no cost observations, and a comparison requires observations for the same
services on both sides. Partial observed totals are labelled partial. Added regression coverage for
one-to-three-day periods, missing search cost on 9 Oct, missing web-gateway on 19 Oct, and actual zero.

## D32. Label scope and aggregation explicitly (Astra, accepted by Lead)
The ring says `in view`; the current alert says `Fleet`. If a full preceding comparison window does
not fit, say that rather than implying there is no earlier data. The caption explains that period
p95 is the request-weighted mean of daily p95s, not a combined percentile. Invalid date links offer
a reset action. The slash shortcut leaves typed slash characters alone inside editable controls.

## D33. API filter consistency and fixed-fixture scope (Data checker, Lead)
The view endpoint now intersects the validated exact service filter with q, matching usage and
overview. Default view ranges clamp to the dataset start. The README documents the supplied nonempty
daily fixture assumption; arbitrary empty datasets or multi-region source schemas are outside this
take-home. No dependencies or framework were introduced.

## D34. Browser verification and final integration (Lead)
The in-app browser was unavailable before navigation (tool sandboxPolicy connection error). An
isolated installed Chrome session with Playwright checked the local server instead. Ten groups
passed, covering pointer/keyboard ranges, drill-down, URL state, filters, failed-fetch recovery,
invalid-date reset, missing-cost and insufficient-assessment copy, and six viewport widths. No
page errors. Screenshots exposed overlapping mobile date labels and cramped comparison text;
z-index and spacing fixes were applied and all browser groups passed again. The numeric action
denominator now counts assessed services only and disappears when there are none (Astra follow-up).
Automated tests: 93 passed. Local browser tooling and run logs remain ignored. README, a submission
draft, and a verification record complete the reviewable deliverable. Employer submission remains
with the applicant under the standing manual-submission instruction.

## D35. UI v3: ring iteration + modern ops-dashboard layout (Owner asked, Lead designed; spec docs/UX.md)
Owner rejected v1 (matrix) as poor. Lead's review of both iterations:
- v1 matrix: every cell tinted pink against a median, so healthy services looked sick (no signal);
  run-on header sentence with nested brackets; tiny ring read as a broken circle; period band a grey
  box detached from rows; "↑ 0.84%" under a value read as a change, but it was the old value.
- v2 big ring: strong hierarchy and a clear headline; chart doubled as range selector; numbers
  doubled as metric switch. But the ring showed status only (no values, so comparing services
  took 8 clicks), used invented aliases ("Notify", "Media"), and the fleet-average chart shrank
  search's 3.6% into a 0.85% line.
v3 keeps v2's ring + brief + numbers-as-switch + chart-as-range, and fixes it: full names and the
period value on every segment, stable order, red only past thresholds, per-service lines in the
"all" chart so the culprit shows at real size, crosshair tooltip, change chips. References: clean
light "agent ops" boards on Pinterest (one primary chart with crosshair, big numerals + chips,
narrated brief, ring summaries). Dribbble blocked by a bot check, not used.

## D36. Full code review: Lead + Astra, agreed changes (Lead)
1. Keyboard range changes lost focus because each refresh re-rendered the timeline (Astra). Band
   updates instantly; refresh debounced; chart never unmounted; refresh never moves focus.
2. Browser recomputed coverage/cost rules (Astra). Server returns every comparison, observation
   count and partial flag; the browser only formats.
3. clean.js ignored its `action` argument (Astra). One source: a single explicit action map.
4. metrics.js `view()` was a 60-line function with a nested closure and `overview()` duplicated it
   (Lead). Split into periodWindows / serviceView / fleetSummary; thresholds become one exported
   THRESHOLDS; `observedDays` vs `expectedDays` vs per-metric observation counts named explicitly;
   no argument-swapping trick; improvement reasons stay chronological (before → after).
5. Delete /api/overview (Lead; Astra agreed): superseded by /api/view; supersedes D25's "keep it".
   Behavioural assertions move to /api/view tests.
6. app.js (584 lines, global mutable state) → ES modules with one state owner and a small
   orchestration module: state.js (URL ↔ state, popstate), api.js (fetch, abort, request ordering),
   format.js, ring.js, brief.js, numbers.js, chart.js, footer.js, main.js.
7. Favicon 404 console error: inline SVG ring favicon.

## D37. Browser checks: optional script, mandatory before sign-off (Lead vs Astra, settled)
Astra asked for reproducible browser tests; Lead refused a Playwright devDependency (breaks D1's
zero-install). Agreed: pure frontend modules (format, state, chart geometry, request ordering with
controlled promises) are unit-tested in `npm test` with zero deps; `npm run check:ui` runs real-browser
checks if Playwright is resolvable, prints SKIPPED + setup instructions otherwise, exits non-zero on
assertion failure. It must pass on this machine before sign-off.

## D38. Keep period assessment and latest status explicit (Builder)
V3's headline, caption, stable ring order and red chart culprit describe the latest week, independent
of the selected dates. Retain D29/D31's period `status`, assessment counts and reasons for API
consumers and existing regressions; add `latestStatus`, `latestOnset`, `latestReasons` per service
and `latestNeedAction` in the summary for the v3 render. `services` remains scoped by the exact
service ∩ q (D33); `ringServices` supplies all eight precomputed period values and histories so dimmed
segments keep their geometry and value lines. `order` always covers all services.

## D39. Coverage is evidence, supplied by the server (Builder)
Each period has explicit observed calendar days, expected days, per-metric observation counts,
complete flags and missing service/date/metric records. Comparison coverage reports the smallest
per-service observation count across both windows (e.g. 6 of 7), with all missing records for its
title. A missing value differs from a missing row; zero requests cannot supply an error-rate or
weighted-p95 observation. Fleet spend remains unavailable if any scoped service has no cost
observations. Chips consume the server's comparison/threshold flags; the browser only formats.

## D40. Browser checks stay optional and dependency-free for ordinary runs (Builder)
The tracked check script dynamically imports Playwright by package name and prints D37's exact
SKIPPED message when unavailable. Local verification may resolve an existing Playwright installation
through ignored node_modules; no dependency or lockfile is added. Prefer downloaded headless
Chromium, with installed Chrome (also Chromium) as the fallback when its executable is missing.
The test transport deliberately ignores AbortController cancellation to exercise the request-ID
protection against a slower old response actually arriving after the new one.

## D41. Stable controls during refresh (Builder)
Mount the chart SVG and slider once; update the band immediately from the sole state owner and
request data after 150 ms. Invalidate a pending request as soon as user input changes, before the
next debounced request starts. Keep metric tab, ring segment and centre nodes in place, and avoid
rebuilding unchanged footer issues. Refreshes do not restore focus with focus() calls. User-initiated
arrow navigation alone moves focus. Explicit sizes in individual UX sections (11 px key hint,
7 px notes, 6/10/20 px spacing, etc.) take precedence over §10's general scales.

## D42. Phase 3 verified; fix round 1 (Lead)
Verified: 105/105 tests; `npm run check:ui` 9/9 groups (Lead ran it; Builder's sandbox can't launch
Chromium); screenshots at 1440 light/dark, 375, selected service, tooltip, no-match. Most of
docs/HANDOFF.md §4 passes. Failures sent back to the Builder, with spec clarifications in UX.md:
1. Fleet chips said "6 of 7 days" for every metric. That reads as if the whole fleet missed a day
   (only web-gateway did), and it wrapped to three lines on a phone. Now "· 1 gap" at fleet scope,
   "· 6 of 7 days" for one service, the title names the service and day, and chips never wrap.
2. Selecting a service dimmed the other seven, so switching service took two clicks. Now
   selection doesn't dim; only typed text that doesn't match does.
3. The tooltip covered the line being read. Now it sits at the top or bottom, whichever is farther
   from the values.
4. Phone: the reason line split "336 / ms"; the spend column sat higher than the other two.
5. No match: empty "—" chips and an "All services" scope line. Now no chips; scope "No match · …".

## D43. Gap note moves out of the chips into one line (Lead)
Fix 1 made chips nowrap, and "↑ from 0.35% · 1 gap" then overflowed the three columns at 375 px
(check:ui caught it). Builder asked for a choice. Lead: chips carry only the change; one amber ◆
line under the numbers names the gap once ("web-gateway has no data for 19 Oct, so its comparison
uses 6 of 7 days"). It's said once instead of three times, and it uses the same ◆ as other data notes.

## D44. Numbers stack as rows below 520 px (Lead)
check:ui: the spend chip ("+2% · was $558") is ~10 px wider than a third of a 360 px screen. The
spec's three columns down to 360 px was too tight. Below 520 px the three tabs become rows (label left,
value + chip right, 2 px left rule for the selected one), the standard phone pattern for metric
tabs. Nothing is truncated or shrunk.

## D45. Final review (Astra): "don't ship" until 4 fixes; all accepted (Lead)
1. The coverage note called a missing value a missing day (auth-api's p95 on 15 Oct: errors and spend
   have 7 days, only p95 has 6). The note now names the metric: "auth-api has no p95 for 15 Oct, so
   its p95 comparison uses 6 of 7 days". A truly missing row still says "no data".
2. Reset fell back to the old response's period, so the band waited for the network (breaks D41).
   The default period is now computed from the dataset bounds and the band moves at once.
3. docs/REVIEW.md said browser checks hadn't run (they have: 13/13); HANDOFF status was stale.
4. README described gap text in chips and hover details; it now describes the shared ◆ note (D43).

## D46. Stop rule: final rounds were test-harness only (Lead)
Fix 4 fixed all D45 app findings (112 tests). The two rounds after it changed only the new Reset
browser check, which Codex couldn't run in its sandbox: it handled an already-aborted route, then
waited for `/api/view` while the app requests `/api/view?`. Final: npm test 112/112, check:ui 14/14,
run by the Lead on macOS (Chromium headless). No further rounds unless a check fails.

## D47. UI v4: liquid glass on black (Owner direction, Lead spec in docs/UX.md)
Owner gave a liquid-glass health dashboard as the reference: keep its glass panels, ring + frosted
disc and bottom-left sentence; swap the flowers for gradient glows on black; cut the text;
analytics only where needed. Lead: 2×2 glass cards (error rate, p95, spend/day, and a "Worst first"
ranking, which is the comparison the ring can't do and replaces v3's tangled all-services chart);
ring = thin glowing arcs with curved names, values only in the disc on hover/selection; period
and the 6 data issues move into top-bar pills, so cards carry no coverage text.

## D48. Type: light system font, no web font (Lead)
Owner called the v3 headline congested and the font poor. The cause was weight 600 + -0.02em tracking
+ a dotted run-on line. Fix: system display font at 300 for numbers/headlines, normal tracking,
and the brief split into aligned label/value rows. A self-hosted web font was rejected: it adds a
download and a licence to track for no measured gain; SF Pro / Segoe light already matches the reference.

## D49. Day dots show the dates are pickable (Owner spotted, Lead spec)
Owner: you only find out the dates are selectable by clicking. Fix without hint text: 30 day dots
under each card chart (bright inside the period, dim outside, hollow for a missing day), handle
pills on the period edges, a hover dot + guide, and col-resize near handles. It shows the
discreteness and the current selection at once, in the reference's own dot vocabulary.

## D50. Anti-slop list added to the spec (Owner asked, Lead audited v3)
Found in v3 beyond the font: instruction captions, triple-stated "1 needs action", jargon labels
("p95 · daily mean"), "·" chains, filler wording ("6 data issues handled"), pill overload risk in v4's top
bar, and glow overuse risk. All ten rules are in UX.md §7 and are checked by the Lead on every screen.

## D51. Gradients are contrast, not art (Owner)
Two static blobs only (violet 16%, blue 12%, blur 120 px); no cyan, no mesh, no drift. They exist so
the glass has something to refract. Greyscale test: the frame still reads as black.

## D52. V4 analytics and persistent controls (Builder)
Keep the existing endpoints and metric semantics. Add `/api/view.days` for the scoped fleet daily
series and `ranking` arrays for each metric, sorted descending with nulls last and alphabetical ties;
the server supplies values, bar proportions, chip directions/percentages and latest-action flags.
Rates and p95 use the existing weighted aggregation. Daily fleet spend is null if any scoped service lacks that day's cost, so a
missing row/value cannot draw false savings. Period spend retains D27's per-service observed-day
averages. Fleet daily red flags identify days when a latest-action service exceeds its D5 baseline
threshold; spend stays neutral. Preserve error-rate precision when serialising ranking values.

Replace v3's shared chart/numbers/footer with persistent card charts, a ranking module and top-bar
popovers. State remains owned by state.js; api.js ordering is unchanged. Drag previews update all
bands immediately and request after release; keyboard/preset changes debounce 150 ms. Reset resolves
from dataset bounds synchronously. Metric changes use the already supplied response. Popovers close
on Escape/outside click and return focus to their pill. Section-specific type values take precedence
over general tokens; D50's anti-slop rules supersede
the older pill-chip and chained issue-line examples.
Browser verification and screenshots for v4 belong to the Lead; Builder runs the dependency-free suite.

D49–D51 and the day-picker/anti-slop additions arrived during implementation. Include the 30 day
dots, hollow missing values, edge handles, hover guide and slider focus ring. D51's static two-blob
spec supersedes D52's earlier drift direction: violet 16% and blue 12%, both blurred 120 px,
with no third blob or animation. Tint the violet centre toward red at 10% when action is needed.
Keep the two static blobs under reduced motion. No cyan; glow is reserved for action arcs/red end dots.

## D53. v4.1: bigger ring targets, full numbers in the disc, warm gradient (Owner feedback, Lead spec)
Owner: selection targets too narrow; show other data; a golden/amber gradient was expected. Segments
24 px with an 80 px-deep invisible hit sector; the disc shows all three metrics + requests/day with their
"was" values on hover/selection; the blue blob becomes golden amber (14%), violet stays. Lead's reading
of "golden or amber gradient" = the background glow; to be confirmed by the owner on the screenshot.

## D54. Ring gaps must account for round caps (Lead)
24 px round caps extend 12 px past each segment end, which closed the 4° gaps (the ring read as one
band with dark nubs). Gap is now computed: visible gap 8 px → angle = (stroke + 8) / r radians.
Also fixed: negative <rect> widths in the mini charts (console errors) when the band has no width yet.

## D55. Disc back to three lines; thin arcs (Owner rejected v4.1 disc, Lead's spec error)
v4.1 put a four-row table in a circle: text touched the edge, "was" repeated the big number, and p95/spend
duplicated the cards that already switch to the selected service. Now the disc shows name, region, value,
and one line "was … · N requests a day". Arcs are back to 14 px like the reference (hit sectors keep the
targets wide); hover/selected states are clearly visible; labels are padded so they never clip; "Worst first"
no longer narrows to the selected service.

## D56. Arcs 20 px, not 14 (Owner)
Owner: the ring elements must look clickable; don't make them too thin. 20 px visible stroke (between v4's
14 and v4.1's clunky 24), plus pointer cursor, hover lift + brighten, and a visible focus ring.

## D57. Final polish and sign-off (Lead)
The disc containment check measured empty bounding-box corners of the 56 px number, so it's relaxed to
85% of the radius (still clearly off the edge); the disc's small line set to 12 px. Owner asked to
finalize and submit: push to the public repo approved by the owner; the own-work declaration and the
final Submit click stay with the owner.
