# UX spec v4 (final): liquid glass on black

Same job as v3 ("Does anything need me today, and why?"), same data and API. v4 restyles the page after
the owner's reference (a liquid-glass health dashboard): black backdrop, soft "agentic" gradients
where the reference had flowers, frosted-glass panels, thin type, and far less text. v3 is in git.

## Rules
1. Minimal text: each panel has a title (≤3 words), one big number, one short chip. Detail lives
   in hover/focus and in the expanded state, never as paragraphs.
2. Only necessary analytics: error rate, p95, spend per day, and a worst-first ranking. Nothing else.
3. Colour: black + glass greys. Gradients are atmosphere only (behind the glass). Red/orange means
   "act" and appears only on services past D5's thresholds. Amber means data notes.
4. Dark only (`color-scheme: dark`). Text contrast ≥ 4.5:1 on the glass.

## Tokens
- Page bg #050507. Frame bg #0a0a0f.
- Gradients: **two** soft blobs only, there to give the glass something to refract, not to be
  looked at. Violet #6d5dfc at 16% opacity behind the ring (420 px, blur 120px); blue #2f6bff at 12%
  behind the cards' top-right (360 px, blur 120px). When a service needs action, the violet blob's
  centre tints toward #ff5a3c at 10%. No cyan, no multi-colour mesh, no animation (static). Test:
  on a greyscale screenshot the blobs must be barely visible; the frame must still read as black.
- Glass panel: background rgba(255,255,255,.055); `backdrop-filter: blur(24px) saturate(140%)`;
  border 1px rgba(255,255,255,.10); inner top highlight `box-shadow: inset 0 1px 0 rgba(255,255,255,.12)`;
  radius 28px; padding 24px. Hover: background rgba(255,255,255,.08). Selected: border rgba(255,255,255,.28).
- Text: primary #f5f5f7; secondary rgba(245,245,247,.62); tertiary rgba(245,245,247,.42).
  Red #ff6a55; red glow rgba(255,90,60,.35); amber #f2b25c; accent line #9db4ff.
- Type: system stack only, no web font (zero downloads): `-apple-system, BlinkMacSystemFont,
  "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", Roboto, sans-serif`.
  **Weights: 300 for every number and headline, 400 body, 500 only for button text. Never 600/700.**
  Letter-spacing: 0 for body, -0.01em at ≥ 40 px (never tighter). Line-height 1.5 body, 1.15 headlines.
  Sizes: 11 / 12 / 13 / 15 / 20 / 40 / 56 / 72 px only. Tabular numerals on every number.
  No "·"-joined chains of more than two items anywhere; split into rows instead.
- Spacing 8 / 12 / 16 / 24 / 32 / 40 / 48. Motion: 160 ms ease on hover/selection and the loader spin only.

## Layout (desktop ≥ 1024 px)
The page bg holds one **frame**: max-width 1240 px, margin 32 px auto, radius 40 px, bg #0a0a0f, 1 px
border rgba(255,255,255,.06), overflow hidden, gradient blobs inside it.
```
┌ frame ─────────────────────────────────────────────────────────────────────────────────┐
│ ◯ Morning view · 30 Oct          [ Find a service or region  / ]  [24–30 Oct ▾]  [◆ 6] │ top bar 80 px
│                                                                                         │
│          web-gateway   SEARCH   auth-api               ┌ Error rate ──┐ ┌ p95 latency ┐ │
│     reports     ╭ frosted disc ╮     ledger            │ 0.60%        │ │ 245 ms      │ │
│                 │      1       │                       │ ↑ from 0.35% │ │ ↑ from 135  │ │
│  payments-api   │ needs action │   media-resize        │ ~~~~~~▁▃▆█●  │ │ ~~~~~▁▃▆█●  │ │
│                 ╰──────────────╯                       └──────────────┘ └─────────────┘ │
│            notifications                               ┌ Spend / day ─┐ ┌ Worst first ┐ │
│ Today                                                  │ $568  +2%    │ │ search ▇▇▇▇ │ │
│ search is getting worse.                               │ ~~~~~~~~~~   │ │ reports ▇   │ │
│ Since 21 Oct · errors 0.84% → 2.70% · p95 336 ms → 1.1 s   [Open search]   …        │ │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```
Grid inside the frame (padding 40 px): two columns `1fr 1.1fr`, gap 40 px. Left: ring (top), brief (bottom,
aligned to the bottom of the right column). Right: 2×2 glass cards, gap 16 px, each min-height 240 px.
Narrow (< 1024 px): below 640 px the frame has margin 0 and radius 0. One column: top bar (find on its own
row) → brief → ring (max 340 px) → cards (2 columns ≥ 560 px, else 1). No horizontal scroll at 320 px.

## 1. Top bar (title + find + period + data issues)
- Left: a 16 px ring glyph (2 px stroke circle, one #9db4ff arc) + "Morning view" 15 px/500 + " · 30 Oct"
  secondary. The glyph is the loader: it spins while loading.
- Find field: glass pill (radius 999, height 40, width 300), placeholder "Find a service or region",
  "/" hint, × when filled. Same behaviour as v3 (filters live; dims the ring; exact name = selection).
- Period pill: glass pill "24–30 Oct" + small ▾. Click opens a glass popover with three presets
  ("Last 7 days", "Last 14 days", "Whole month") + "Reset". Dragging on any card chart also sets it.
  The text always shows the current period; the comparison period goes in its title attribute.
- Data pill: glass pill "◆ 6" (amber ◆). Click opens a glass popover listing the 6 issues, one per line:
  "19 Oct · web-gateway · no data · left blank". When the period's comparison is incomplete, the
  coverage note ("web-gateway: 6 of 7 days") is the popover's first line, and the pill shows a small amber dot.
  Coverage text never appears on the cards.

## 2. The ring (status + selector) and the frosted disc
- SVG 420 px (narrow: 100%, max 340). A thin outer guide circle (1 px rgba(255,255,255,.12)), r=200.
- 8 arc segments on r=168, stroke-width 14, round caps, gap 6°, in API order (needs action first,
  clockwise from 12). Steady: rgba(255,255,255,.18). Needs action: gradient stroke #ff5a3c→#ff9a5c plus
  a soft glow (SVG feGaussianBlur stdDeviation 6, same red at 60%). Hover: .32. Selected: #f5f5f7.
  Filtered out: .06 and not focusable.
- Service names sit on the guide circle as curved text (`<textPath>`), 11 px uppercase, letter-spacing
  .08em, secondary colour (red for needs action, primary for selected). Bottom-half labels use a reversed
  path so they read left to right (the reference's "RECOVERY" is upside down; don't copy that).
- No values on the ring. Hover/focus a segment → the disc shows that service's value.
- Frosted disc in the centre: 220 px circle, glass recipe + radial highlight (top-left white 10%).
  Default: number 72 px/300 ("1", red if > 0 else primary) + "needs action" 15 px secondary.
  Hover/focus a segment: service name 20 px + its active-metric value 40 px/300 + "normal 0.63%" 13 px tertiary.
  Selected: same as hover, persistent, plus "Show all" 13 px underlined. Clicking the disc returns to all.
- Segment = role=button, aria-pressed, aria-label "search, error rate 2.70%, needs action". ←/→ move.

## 3. Brief (bottom left): rule-based, never labelled "AI"
```
Today · since 21 Oct                     13 px tertiary
search is getting worse.                 40 px / 300, "search" primary, rest secondary
Errors    0.84%  →  2.70%                15 px: label tertiary (80 px column), values primary
p95       336 ms →  1.1 s                same grid, 8 px row gap
[ Open search ]                          white pill, 20 px above
```
- The period/scope line is gone from the brief: the period lives in the top-bar pill.
- Steady: "Today" label, headline "All 8 services are steady.", no rows, no button.
- No match: headline "No service matches “xyz”.", no rows, no button.
- Button: bg #f5f5f7, text #0a0a0f, 14 px/500, height 44, padding 0 22, radius 999, "Open search"
  (selects it); when a service is selected it reads "Show all". Hidden when steady.
- Spacing: label → 12 → headline → 20 → rows → 24 → button.
- Headline and rows always describe the latest date (unchanged rule).

## 4. Cards (the analytics): 2×2 glass panels
Cards 1–3 are the metric switch (role=tab in a tablist; selected = brighter border + 2 px #9db4ff
underline under the title). The selected metric drives the ring values, the disc and card 4.
Each of cards 1–3:
- Title 13 px secondary ("Error rate", "p95 latency", "Spend / day").
- Number 56 px/300 tabular ("0.60%", "245 ms", "$568").
- Chip 12 px/500, glass pill (radius 999, padding 3px 10px): "↑ from 0.35%". Red text + red 14% bg when it
  crosses thresholds; otherwise secondary on rgba(255,255,255,.08). Spend chip always neutral.
- Mini chart at the bottom, 100% × 84 px: the scope's daily line (all services = the fleet daily value;
  one service = that service), 1.5 px #9db4ff; the segment past the threshold red, ending in a glowing dot
  (r 4, glow) on the last day, like the reference's white dot. Selected period = soft white 6% band.
  Under it, 3 tick labels 11 px tertiary ("1 Oct", "16", "30"). Missing day = gap.
  Dragging on the chart sets the period (snaps to days; same pointer and keyboard rules as v3's band; the
  band is a focusable role=slider). Hover shows a small glass tooltip with the day and value.
- **Day picker affordance (no hint text)**: a row of 30 day dots under each mini chart, 3 px circles,
  evenly spaced on the chart's x positions, 6 px below the plot. Inside the selected period: #f5f5f7 at
  90%; outside: rgba(255,255,255,.22). Missing day: hollow ring. The period's two edges get handle pills
  (3×14 px, radius 2, #f5f5f7 70%) on the dot row. Hover over the chart: the day under the pointer gets
  a 5 px dot + 1 px vertical guide, and the cursor is `col-resize` near a handle, `pointer` elsewhere.
  Keyboard focus on the slider shows the same dots with a 2 px focus ring around the period.
Card 4 "Worst first":
- Title 13 px secondary + active metric name tertiary (" · error rate").
- One row per service in view, 22 px tall: name 13 px left (red for needs action), a 4 px rounded bar
  (length ∝ value ÷ max in view; red gradient for needs action, rgba(255,255,255,.28) otherwise),
  value 12 px tabular right. Sorted by the active metric, descending. Clicking a row selects the service.
- This is the comparison the ring can't do; it replaces v3's spaghetti "all services" chart.

## 5. States
Loading: ring glyph spins; segments at .06; disc "—"; cards "—" with an empty chart line.
Refresh never blanks; stale responses are ignored (unchanged). Error: headline "Couldn't load the data." +
white pill "Retry". No match: headline as above, cards "—", ranking shows one line "No services".

## 6. Kept from v3 (must not regress)
URL state (q, service, from, to, metric) with Back/Forward; `/` shortcut; Esc clears; abort + request
ordering; refresh never moves focus; metric-aware coverage text from the server; all 6 issues listed;
no innerHTML with data; favicon = ring glyph; zero dependencies; npm test + npm run check:ui.

## 7. Anti-slop list (check every screen against this)
1. No instruction captions: no "Drag the shaded range…", no "needs action first, clockwise". The UI
   explains itself (day dots, handles, cursor); aria-labels carry the words for screen readers.
2. No "·" chains of 3+ items, no "vs" sentences in labels. One fact per line.
3. No repeated facts: "1 needs action" appears once (the disc). The headline names the service;
   it doesn't restate the count. The red segment is the third signal and it carries no text.
4. No pill soup: pills only for the find field, period, data issues and the one white button. Chips
   are text with a tinted background, not outlined pills, and only on cards 1–3.
5. No decorative glow: glow only on the needs-action segment and the red end dot. Blobs ≤ 16%
   opacity, static, two only (see Tokens).
6. No uppercase-tracked labels except the ring names. Sentence case everywhere ("p95 latency", not "P95 Latency").
7. No greeting, avatar, bell, sparkle icon, "AI", "insights" or "smart" wording. No emoji.
8. No jargon modifiers: "p95 latency", not "p95 · daily mean"; the "daily mean of p95" detail lives in
   the card's title attribute.
9. No trailing filler words: "6 issues", not "6 data issues handled"; "Show all", not "Return to all services".
10. Numbers never wrap and never share a line with more than one other number.

## 8. v4.1 changes (Owner feedback on the built ring; supersede earlier lines where they conflict)
- **Segments**: stroke-width 24 (was 14), gap 4°. Each segment also gets an invisible hit path: the full
  annular sector from r=118 (disc edge) to r=200 (guide circle), so the click/hover target is ~80 px deep.
  Hover: segment colour .32 + 2 px scale-out along the radius (transform, 160 ms). Selected: #f5f5f7 with a
  soft white glow (feGaussianBlur 5, white at 35%). Focus ring follows the hit path.
- **Disc shows the service's full numbers** on hover/selection (default view unchanged):
  name 20 px/400 + region 12 px tertiary; active metric 40 px/300; then a 3-row list, 13 px, label tertiary
  left / value primary right / was-value tertiary right: the other two metrics + "Requests / day"
  (e.g. "Errors 0.22% · was 0.19%" laid out as columns, not a dotted chain). "Show all" under it.
  Disc grows to 240 px to fit; nothing else moves.
- **Warm gradient**: the blue blob is replaced by golden amber #f5b041 at 14% (380 px, blur 120) behind
  the cards; violet #6d5dfc 16% stays behind the ring. Still two static blobs; greyscale test still applies.

## 9. v4.2 (Owner: the disc "looks like shit"; supersedes §8 where it conflicts)
- **Disc = 3 lines, never a table.** Default: count + "needs action". Hover/selected: name 20 px/400,
  region 12 px tertiary, value 56 px/300, then ONE line 13 px tertiary: "was 0.19% · 164k requests a day"
  (requests abbreviated: 164k, 1.2M). Nothing else. All text stays inside a 70% inner circle (no edge contact).
  Disc 220 px. The other metrics are not repeated: the cards already switch to the selected service.
- **Arcs**: visible stroke 20 px (owner: must look clickable, not thin), round caps, visible gap 8 px (D54 formula). Steady rgba(255,255,255,.14);
  hover .42 + 3 px radial lift; selected #f5f5f7 + white glow 30%; needs action keeps the red→orange
  gradient + glow (selected needs-action = gradient + white outer glow). Invisible hit sectors stay
  (r 118–200), so targets remain wide.
- **Labels**: SVG viewBox padded so curved names never clip at any width (check REPORTS/LEDGER sides).
- **Worst first card**: always lists every service in the period's scope of the find text, NOT narrowed by
  selection; the selected row is highlighted (primary text + 6% white row bg); click toggles selection.
