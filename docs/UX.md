# UX spec: the morning page

One person, one question: **"Does anything need me today, and why?"**
Ten minutes, most mornings the answer is "no", and the page should say so in one line.

## Design rule

Every element on screen does more than one job. If an element does only one job and another
element could absorb it, the element goes. No tabs, no modals, no sidebars, no settings.

## The four elements

### E1. The sentence (summary + alert + headline numbers)
Two lines of plain text at the top, generated from the data, numbers in tabular figures.

> (ring) **search is getting worse** as of 30 Oct, since 20 Oct: errors 0.6% → 3.6%, p95 250 ms → 1.4 s.
> 24–30 Oct · **1 of 8** services need action · error rate **0.42%** (was 0.31%) · spend **$5,210** (+3%)

- **Line 1 (the alert) is always "as of" the latest date in the data** (D5), whatever period or filter
  is chosen. Quiet day: "All 8 services steady as of 30 Oct."
- **Line 2 (the numbers) follows the period and whatever rows are visible** (E2 filter). Its first
  words name the period ("24–30 Oct · drag the bar to change" until the range is first changed),
  so the date control is announced right where its effect is.
- **Coverage is stated, never hidden**: if the period or the comparison window has missing days or
  null values for the rows in view, line 2 adds e.g. "(web-gateway: 6 of 7 days)". Rates use the
  days that exist; spend compares per-day averages so a missing day can't fake a drop (D18).
- The service name in line 1 is a link: it applies that service as the filter (same as clicking its row).

### The ring (one reusable element, two jobs)
The owner's existing ring: a 14 px circle, 2 px stroke, faint track + one arc, round caps, always
paired with 1–3 words. Here it is the same element in two states:
- **Loading**: the arc spins (0.9 s linear), word "Loading". The only motion on the page.
- **Loaded**: it stops and becomes the fleet status at the start of line 1. The circle is split into
  one segment per service in view: grey = steady, red = needs action. Words: "All steady" or
  "1 needs action". Clicking it when it has a red segment applies that service as the filter.
Why only here: the page has no other waits or states to show; more would be decoration.

### E2. The find field (search + service filter, one visible state)
A single text field above the matrix, placeholder "Filter by service or region", with an × to clear.
- Typing filters the matrix rows live (service or region, case-insensitive): the **search** stretch.
- **The field's text is the filter, and everything follows it**: E1 line 2 and the ring count only
  the visible rows. Clicking a row (or the name in E1, or the ring) writes that service's name into
  the field and expands the row: the **service filter** (core). It's always visible what's applied.
- Esc or × clears it. `/` focuses it from anywhere. Filter and period are mirrored in the URL query
  string, so a link reproduces the view.

### E3. The timeline (date range + comparison period)
A 30-day axis directly above the matrix, sharing its columns exactly. Day labels every 7 days,
weekend columns tinted very lightly so the Saturday/Sunday dips aren't read as problems.
- The selected period is drawn as a **shaded band with two handles**, default = the last 7 days.
  Drag the band to move it, drag a handle to resize, drag on empty axis to draw a new one: the
  **date range** stretch. A "reset" link appears next to the period text in E1 only when changed.
- Pointer events (mouse + touch); hit area at least 32 px tall; `touch-action: none` on the axis only.
- Keyboard: the band is one focusable slider (role="group", labelled with its dates): ←/→ move by a
  day, Shift+←/→ change length.
- The period drives E1 line 2: compared with the same-length period just before it; with nothing
  earlier, it says "nothing earlier to compare".

### E4. The matrix (overview + trend + drill-down + data notes)
A real `<table>`, one row per service:

`service · region | 30 day cells | error rate · p95 · cost for the period, each with ↑/↓ vs before`

- **Order**: flagged rows are pinned to the top in every sort; the rest follow the active sort.
- **Day cells**: shade = that day's value vs **the service's own** first-14-day median, for the active
  metric. Neutral grey near baseline, deepening red as it gets worse. `reports` (always ~1 s) looks
  calm; `search` lights up from 20 Oct. One muted caption under the table: "shade = vs each service's normal".
- **Metric headers**: Errors / p95 / Cost are normal sortable headers (▾ marker, `aria-sort`).
  The sorted column is also the metric the cells are shaded by. Default: Errors.
- **Data notes where they happened**: a cell with an issue gets a small amber ◆ corner mark; a missing
  day is an empty outlined cell. Hover shows a tooltip with that day's numbers and note; this is a
  mouse-only extra, never the only place information lives.
- **Rows, not cells, are focusable**: each row is one tab stop (Enter/Space toggles). Click or tap
  anywhere on a row (including a cell) → it applies the filter (E2) and expands in place: two small
  line charts on the same 30 columns (error rate, p95), the period band shown, and that service's
  data notes as text lines (date, what was wrong, what we did). Click again / Esc / × → back.
- The quarantined `Payments-API` row is marked on the cell it most likely belongs to (web-gateway,
  19 Oct, the empty cell), with the note saying so.
- **Under the table: `<details>` "5 data issues handled"** — one line per issue: service, date,
  what was wrong, what we did. This is the page's answer to "tell us what you did" and the
  no-hover path to every note.

## What was removed, and where its job went

| Would normally be | Removed because |
|---|---|
| Service dropdown | E2 field holds the filter; E4 row / E1 name / ring write into it |
| Date pickers | E3 band with handles on the shared axis |
| KPI cards | E1 sentence: the numbers read as a sentence, with their context |
| Separate charts section | E4 row expands in place, same x-axis |
| Data quality panel | E4 ◆ marks + expanded-row notes + one `<details>` list |
| Metric tabs | E4 column headers |
| Legend | one muted caption + E3 labels |

## User flow (minimal steps)

```mermaid
flowchart LR
  A[Open page] --> B{Read the sentence}
  B -- "All steady" --> Z[Done · 0 clicks]
  B -- "X is getting worse" --> C[Click X]
  C --> D[See its charts + notes in place]
  D --> Z2[Done · 1 click]
  B -. optional .-> E[Move the band / type a filter / sort a column]
```

- Quiet morning: **0 clicks**.
- Something is wrong: **1 click** to see why and since when.
- Everything else (period, search, metric) is optional and never on the main path.

## States
- Loading: the ring (below) spins at the start of the sentence line with one word, "Loading";
  the matrix shows 8 empty grey rows. No other spinner anywhere.
- API error: the sentence says what failed and how to retry; nothing else renders.
- Find matches nothing: one muted row "No service or region matches 'x'".
- Narrow screens (< 640 px): number columns move under the service name; the 30 cells keep their
  width (cells shrink to fit, min 6 px); the page never scrolls sideways.

## Visual
- Follows the OS light/dark setting. Neutral greys; one red scale (worse); one amber (data notes);
  nothing else coloured.
- System UI font, tabular figures for every number. One type size for body, one larger for the
  first sentence line. No cards, no shadows, no rounded panels: whitespace and hairlines.
- Accessible: real `<table>` semantics, `aria-expanded` on rows, one tab stop per row, colour never
  the only signal (↑/↓ arrows, ◆ marks, text notes), contrast AA in both themes.
