# UX spec v3 (final): the morning page

One person, one question: **"Does anything need me today, and why?"**
Ten minutes. On most mornings the answer is "no", and the page says so in one line.

v1 (service × day matrix) and v2 (big service ring) are in git history. D30 records what v3 keeps
from each and why. This file is the build contract: every size, colour and behaviour below is meant
literally. Where it's silent, choose the quieter option.

---

## 0. Design rules
1. **Every element does more than one job.** Six elements total (§2–§7). Add nothing else: no
   sidebar, tabs bar, cards, modals, icons that aren't data, legends, gridlines, avatars or "AI" sparkle.
2. **Colour means "act".** Red only where D5's thresholds are crossed. Everything healthy is grey.
   Amber only for data notes. No other hues.
3. **Words first.** The headline states what's wrong in a sentence; charts show since when and how much.
4. **Stable geometry.** Filtering and switching metric never move things around; they dim or recolour.
5. **Modern-dashboard vocabulary, used with restraint** (references: clean "agent ops" boards on
   Pinterest/Dribbble): one large primary chart with a crosshair tooltip; big tabular numerals with a
   small change chip; a narrated "brief" in sentences; a ring as the at-a-glance summary.

## 1. Layout

### Desktop (≥ 960 px)
```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ Service operations / Morning view                     [ Find a service or region   / ] │ 64 px bar
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                    │ All services · 24–30 Oct vs 17–23 Oct             │
│          ╭──── ring ────╮          │                                                    │
│     ╭ notifications  auth-api ╮    │ search is getting worse.                          │
│  search                    ledger  │ Since 21 Oct · errors 0.84% → 2.70% · p95 336 ms → 1.1 s
│  2.70% ↑        1          0.21%   │                                                    │
│ reports    need action    media-…  │ Error rate      p95 · daily mean   Spend / day     │
│  0.91%      of 8 in view   0.76%   │ 0.60%           245 ms             $568            │
│     ╰ web-gateway  payments-api ╯  │ [↑ from 0.35%]  [↑ from 135 ms]    [+2% · was $558]│
│                                    │ ▔▔▔▔▔▔▔▔▔▔▔                                         │
│      as of 30 Oct · clockwise:     │ ┌ chart 30 days, period band, crosshair ─────────┐ │
│      needs action first            │ └────────────────────────────────────────────────┘ │
│                                    │ 1 Oct              16 Oct                 30 Oct    │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ ▸ 6 data issues handled                           Drag the shaded range to change period │
└────────────────────────────────────────────────────────────────────────────────────────┘
```
- Container: max-width 1200 px, centred, side padding 40 px.
- Main grid: two columns `minmax(360px, 5fr) 7fr`, column gap 56 px, top padding 40 px.
- Left column (ring) is `position: sticky; top: 24px`.
- Footer: hairline on top, padding 20px 0 40px.

### Narrow (< 960 px), one column in this order
Top bar (title over the find field, field full width) → headline block (§4) → ring (§3, width
`min(100%, 340px)`, centred) → numbers (§5, three columns down to 520 px; below 520 px they stack as rows, see §5)
→ chart (§6, full width, 200 px tall) → footer. Side padding 16 px. Never scrolls sideways at 320 px.

## 2. Top bar: title + find field (search + service filter)
- Left: "Service operations" 15 px / 600, then " / Morning view" 15 px / 400, muted colour.
- Right: the find field. 280 px wide (100% on narrow), 36 px tall, 1 px hairline border, radius 8 px,
  padding 0 12 px, 15 px text, placeholder "Find a service or region". At the right inside the
  field: a key hint "/" (11 px, 1 px hairline border, radius 4 px, padding 1 px 5 px, muted); when
  the field has text the hint is replaced by a "×" clear button (24×24 hit area, aria-label "Clear filter").
- Typing filters live (debounce 120 ms): substring match on service or region, case-insensitive.
  Everything follows the matching services (ring dims the rest, headline/numbers/chart recompute).
- Selecting a service anywhere writes its exact name into the field. Esc in the field clears it.
  `/` anywhere (not while typing in an input) focuses the field.
- No match: scope line reads "No match · 24–30 Oct"; headline reads "No service or region matches “xyz”." Numbers show "—". Chart shows
  an empty axis. The ring dims all segments.

## 3. The ring (fleet status + service selector + per-service value + loading)
The owner's ring, grown up from the 14 px loader into the page's anchor. One SVG, viewBox 0 0 360 360,
displayed at 360 px (narrow: up to 340 px, scales).

**Geometry**: centre (180,180), outer radius 172, inner radius 108. One annular segment per service
(8 here, all services, always; geometry never changes). Gap between segments 2.5°. Corners rounded by
drawing each segment path with `stroke` = its own fill, `stroke-width: 8`, `stroke-linejoin: round`,
after insetting the path by 4 px (gives 4 px rounded corners without arc maths).
**Order**: clockwise from 12 o'clock: services needing action first, then alphabetical. Order is
stable: it doesn't change with metric or period.
**Segment content** (centred on the segment's mid-radius, horizontal text, not rotated):
- line 1: full service name, 13 px / 500 (no aliases: "notifications", not "Notify");
- line 2: the active metric's period value, 12 px tabular, muted (e.g. "0.21%", "156 ms", "$56/day"),
  with " ↑" in red if the service needs action.
**Segment states**:
- steady: fill `--seg` (light #ececef / dark #232327), text `--text`.
- needs action: fill `--red-tint` (light #fbe3e1 / dark #3a1d1c), text `--red`, value line red.
- hover: fill one step darker (light #e3e3e7 / dark #2c2c31); cursor pointer.
- selected: fill `--text` (inverted: light #1c1c1e / dark #f2f2f3), text `--bg`.
- filtered out (typed text in the find field doesn't match): opacity .28, not focusable, not
  clickable. **Selecting a service does not dim the others**: when the field holds exactly the
  selected service's name, all segments stay normal and clickable, so the lead can jump straight
  from one service to another.
- keyboard focus: 2 px focus ring in `--text` offset 2 px (use an outline path on top).
Each segment is `role="button"`, `tabindex="0"`, `aria-pressed` = selected, `aria-label`
"search, ap-southeast-1, error rate 2.70%, needs action". Enter/Space toggles. ←/→ move focus to the
previous/next segment.
**Centre** (a button, `aria-label` "Show all services"):
- All services: count 64 px / 300 tabular ("1"), then "need action" 15 px, then "of 8 in view" 13 px
  muted. Zero → "0" grey and "need action". When a filter hides some: "of 3 in view".
- One service selected: service name 17 px / 600, region 13 px muted, then "Show all" 13 px underlined.
  Clicking the centre returns to all services.
- Loading: the 14 px loader ring (2 px stroke, faint track, one arc, round caps, spins 0.9 s linear;
  no spin under prefers-reduced-motion) + "Loading" 13 px; segments drawn empty `--seg` with no text.
**Caption** under the ring, 13 px muted, centred: "As of 30 Oct · needs action first, clockwise".

## 4. The brief (alert + reasons + scope), the "operator" sentence block
- Scope line, 13 px muted: "All services · 24–30 Oct vs 17–23 Oct" (or "search · ap-southeast-1 ·
  24–30 Oct vs 17–23 Oct"). If the period isn't the default, append " · Reset" (underlined button).
  If there's no earlier window: "… · nothing earlier to compare".
- Headline, 36 px / 600, letter-spacing -0.02em, line-height 1.15, max 2 lines (narrow 28 px):
  - All services: "search is getting worse." · "search and ledger are getting worse." ·
    "3 services are getting worse." · "All 8 services are steady."
  - One service: "search is getting worse." · "search is steady."
  - Service names in the headline are buttons (no underline until hover) that select the service.
- Reason line, 15 px, tabular, muted except numbers in `--text`:
  "Since 21 Oct · errors 0.84% → 2.70% · p95 336 ms → 1.1 s". Steady: "No service crossed the alert
  thresholds in the last 7 days." The headline and reason line always describe the latest week
  (as of 30 Oct), whatever period is selected. The numbers and chart follow the period.
- Spacing: scope → 12 px → headline → 10 px → reason → 32 px → numbers.

## 5. The numbers (three headline numbers + metric switch)
`role="tablist"` with three `role="tab"` columns of equal width, `aria-controls` = the chart.
Each tab: label 13 px muted · 6 px · value 28 px / 500 tabular · 8 px · change chip.
- Error rate: "0.60%", chip "↑ from 0.35%".
- p95 · daily mean: "245 ms", chip "↑ from 135 ms".
- Spend / day: "$568", chip "+2% · was $558".
- Chip: 12 px / 500, padding 2px 8px, radius 999 px. Red tint + red text when the change crosses
  that metric's D5 threshold for the scope; otherwise `--chip` (light #efeff1 / dark #26262a) with
  muted text. Spend chip is always neutral (cost isn't an alert metric).
- Incomplete comparison: chips stay short (only the change). Instead, one line under the three
  numbers, 13 px muted, amber ◆ first: "◆ web-gateway has no data for 19 Oct, so its comparison uses
  6 of 7 days." (one sentence per affected service, max 2, then "and N more"). Hidden when complete.
  No previous window: chips read "no earlier week". No value at all (no match): no chips, no line.
- Chips never wrap (`white-space: nowrap`) and must fit their column at 320 px. Labels, values and
  chips align to the top of each column.
- Selected tab: 2 px bar in `--text` across the full column width, 12 px under the chip.
  Unselected: no bar. Hover: label goes `--text`. Default selected: Error rate.
- **Below 520 px the tabs stack as three rows** (full width, 56 px min height, hairline between):
  label 13 px muted on the left; value 22 px / 500 and the chip on the right, on one line, right-aligned.
  The selected row shows a 2 px `--text` rule on its left edge instead of the bottom bar. ↑/↓ also move.
- Arrow keys move between tabs (roving tabindex). Selecting a tab changes the chart and the ring's
  value lines. It's kept in the URL as `metric=`.

## 6. The chart (trend + date range + crosshair + data notes)
One SVG, width 100% of the column, height 240 px (narrow 200 px). Inner padding: top 20, right 96
(room for end labels), bottom 28, left 0. `role="img"` with an `aria-label` sentence summarising it,
plus the period band as a separate focusable control.
- **All services**: one 1.25 px line per service in view, `--line` (light #c7c7cc / dark #4a4a50).
  Services needing action: 2 px `--red`, drawn last, with an end label at the right
  "search 3.60%" (12 px, red). Steady services get no labels.
- **One service**: its line 2 px `--text`; its normal (first-14-day median) as a 1 px dashed
  `--muted` line labelled "normal 0.63%" at the right end. Days past D5's thresholds: dots 3 px red.
- **Missing day**: a gap in that line (never interpolated).
- **Y scale**: 0 to max visible value × 1.1. Max label top-left inside the plot, 12 px muted.
  No gridlines; one 1 px hairline baseline.
- **X axis**: labels "1 Oct", "16 Oct", "30 Oct" (first, middle, last), 12 px muted. Weekends: no
  shading (the dips are explained in the README, and shading added noise in v1).
- **Period band**: fill `--band` (light rgba(28,28,30,.06) / dark rgba(255,255,255,.07)) across
  the plot height, between the selected days. Two handles at its edges: 4×28 px, radius 2 px, `--muted`,
  vertically centred, cursor ew-resize, hit area 24 px wide × full height. Drag the band to move it,
  a handle to resize it, or empty space to draw a new one; snap to whole days; minimum 1 day. Pointer
  events; `touch-action: none` on the chart only. Keyboard: band is `tabindex=0`, `role="slider"`
  with `aria-valuetext` "24 to 30 October"; ←/→ move one day, Shift+←/→ resize one day, Home/End
  jump. **The band updates instantly on input; data refresh is debounced 150 ms; the chart is never
  unmounted during a refresh, and focus is never moved by a refresh** (fixes review finding 1).
- **Crosshair**: on pointer move (mouse/pen only, not while dragging), a 1 px `--muted` vertical line
  snapped to the nearest day plus a tooltip. Tooltip: bg `--surface` (light #ffffff / dark #1b1b1e),
  1 px hairline border, radius 8 px, padding 8px 10px, 12 px text, no shadow, offset 12 px from the
  line and flipped to stay inside. Vertically it sits at the top or bottom of the plot, whichever is
  farther from the hovered day's highest plotted value, so it never covers the line being read. Content: date ("Tue 21 Oct"); All: the needs-action services first,
  then the top 3 by value, each "name value"; One service: value, normal, and the data note if any.
- **Data notes**: 7 px amber ◆ centred on the x-axis under each day with a note for a service in view.
  Hovering the day shows the note in the tooltip.
- Under the chart, 13 px muted: "Drag the shaded range to change the period."

## 7. Footer: `<details>` "6 data issues handled"
Summary 13 px, muted, with ▸/▾. Open: one line per issue, 13 px, in a 4-column grid
(date 64 px · service 120 px · what was wrong · what we did, muted), hairline between rows.
These are the page's answer to "tell us what you did" and the hover-free path to every note.

## 8. User flow (only the needed steps)
```mermaid
flowchart LR
  A[Open] --> B{Read the headline}
  B -- "All 8 services are steady." --> Z[Done · 0 clicks]
  B -- "search is getting worse." --> C[Reason line: since when, how much]
  C --> Z1[Done · 0 clicks]
  C -. want the shape .-> D[Click search in the ring or the headline] --> Z2[Done · 1 click]
  B -. optional .-> E[Find · switch metric · move the period]
```

## 9. States
- **Loading**: ring centre shows the loader; brief shows a 36 px tall grey bar (`--seg`, radius 6,
  60% width) instead of the headline; numbers show "—". No other spinners.
- **Refreshing** after a filter/period change: nothing blanks; the old view stays until the new
  response arrives; a stale response is aborted (AbortController) and ignored.
- **API error**: headline "Couldn't load the data." Reason line shows the server's message. A
  "Retry" button (1 px hairline, radius 8, 32 px tall). Nothing stale stays on screen.
- **Back/Forward**: state lives in the URL (`q`, `service`, `from`, `to`, `metric`); popstate
  restores it without pushing a new entry.

## 10. Tokens (CSS custom properties on :root; dark set under prefers-color-scheme: dark)
| token | light | dark |
|---|---|---|
| --bg | #fafaf9 | #111113 |
| --surface | #ffffff | #1b1b1e |
| --text | #1c1c1e | #f2f2f3 |
| --muted | #6b6b70 | #9a9aa0 |
| --hairline | #e6e6e3 | #2a2a2e |
| --seg | #ececef | #232327 |
| --chip | #efeff1 | #26262a |
| --line | #c7c7cc | #4a4a50 |
| --red | #c4302b | #ff6159 |
| --red-tint | #fbe3e1 | #3a1d1c |
| --amber | #b7791f | #e0a43a |
| --band | rgba(28,28,30,.06) | rgba(255,255,255,.07) |
Type: `-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif`;
`font-variant-numeric: tabular-nums` on every number. Sizes only 12 / 13 / 15 / 17 / 28 / 36 / 64.
Spacing only 4 / 8 / 12 / 16 / 24 / 32 / 40 / 56. Motion: only the loader spin, and 120 ms
colour transitions on hover. Favicon: the ring as an inline SVG data URI in index.html.
Contrast ≥ 4.5:1 for text in both themes; colour is never the only signal (↑, words, ◆).

## 11. Evaluation checklist (what SafeAI reads for → where we prove it)
| They read for | Proof in this repo |
|---|---|
| Core: API + page | `src/server.js` routes; the page renders only `/api/view` |
| Core: 2–3 numbers someone can decide from | §4 headline + §5 numbers, each with a "was" |
| Core: filter by service | §2 find field; §3 ring segments; §4 headline names |
| Stretch: date range + search | §6 period band; §2 find field (service *or region*) |
| Stretch: page points something out | §4 "search is getting worse." with since-when |
| Stretch: a test for data handling | `test/clean.test.js`, `test/metrics.test.js` |
| Does it run? (one command) | `npm start`, zero dependencies, Node ≥ 20; `npm test` |
| Can we follow it? | README: run, layout of the code, the 6 rough edges table, decisions.md link |
| Did you check your own work? | tests + `docs/REVIEW.md` (browser checks, reviews, what was fixed) |
| One thing you'd change | README "What I'd change" section, one item, specific |
| Rough edges handled + told | footer list on the page + README table |
| Public repo, no secrets | secret scan before push; no .env, no logs, no agent transcripts |
