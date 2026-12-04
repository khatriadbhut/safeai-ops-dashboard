# Handoff: how to keep driving this project

If the orchestrating Claude session stops, any Claude (or person) can continue from this file.
The UI contract is `docs/UX.md` (v3, final). Decisions are `decisions.md` (D1–D37+). The brief is
`docs/BRIEF.md`. Agent prompts and outputs live in `.codex-runs/` (git-ignored, local only).

## 1. Roles (D19, D35–D37)
| Role | Who | Rule |
|---|---|---|
| Lead | Claude | Writes specs, prompts and decisions; checks every output; commits. **Writes no app code.** |
| Builder | Codex `gpt-6.1-sol`, effort high | Writes all code, tests and README. |
| Reviewer | Codex `gpt-6-astra`, effort medium/high, read-only | Short reviews, word-capped. |
| Design check | Claude subagent | Optional: screenshots vs `docs/UX.md`. |
| Owner | Adbhut | Final say. Wants: minimal elements doing many jobs, ring kept, modern + professional, no AI slop. |

## 2. Status (update this block every round)
- `main` = a822d40, pushed to the public repo https://github.com/khatriadbhut/safeai-ops-dashboard
  (UI v1 matrix, 93 tests). The owner rejected that UI.
- Local branch `phase2-codex-late-output` = UI v2 (big ring), kept for reference only.
- FINAL: UI v4.2 (glass), npm test 118/118, check:ui 13/13; pushed to origin/main. Owner submits the form.
  **Not pushed.**
- D45 fixes done (fix 4) + test-harness rounds 5–6: npm test 112/112, check:ui 14/14 (D46).
  covers them.
- Next: verify fix 4 (npm test, npm run check:ui, screenshots), commit, quick Astra re-check of the fix
  diff only, then ask the owner before pushing (§6) and update docs/SUBMISSION.md's agent-use answer.

## 3. Exact commands
Run from the repo root. Always `command codex`: `codex` is a shell function wrapper.
```sh
# Builder round (writes code). Network flag lets it bind 127.0.0.1 for check:ui.
command codex exec -m gpt-6.1-sol -c model_reasoning_effort=high -s workspace-write \
  -c sandbox_workspace_write.network_access=true -C "$PWD" \
  -o .codex-runs/<name>.out.md - < .codex-runs/<name>.md > .codex-runs/<name>.log 2>&1

# Reviewer round (read-only, keep the prompt word-capped)
command codex exec -m gpt-6-astra -c model_reasoning_effort=medium -s read-only -C "$PWD" \
  -o .codex-runs/<name>.out.md - < .codex-runs/<name>.md > .codex-runs/<name>.log 2>&1

# Verify
npm test                      # must be all pass
npm run check:ui              # real browser; writes .codex-runs/shots/*.png; must pass
PORT=3917 node src/server.js  # then open http://127.0.0.1:3917 for manual screenshots
```
Run long agent rounds in the background; read only the `.out.md` file (the `.log` is huge).

## 4. Acceptance checklist (every item must pass before commit)
Check on screenshots at 1440×900 light, 1440×900 dark and 375×812 light, plus the browser script.

**Global**
- [ ] Exactly six elements: top bar, ring, brief, numbers, chart, footer. Nothing else on screen.
- [ ] Only the hues in UX §10. Red appears only for search (the only service past thresholds).
- [ ] No cards, shadows, gradients, gridlines, decorative icons. No console errors (favicon present).
- [ ] No horizontal scroll at 320 / 375 / 960 / 1440.
- [ ] Every number tabular; type sizes only 12/13/15/17/28/36/64.

**Top bar (§2)**
- [ ] "Service operations / Morning view" left; find field right (280 px, 36 px, radius 8, "/" hint).
- [ ] Typing "ap-south" dims non-matching ring segments to .28 and recomputes numbers/chart.
- [ ] "/" focuses the field; Esc clears; × appears when there's text.

**Ring (§3)**
- [ ] 8 segments, clockwise from 12 o'clock: search first (needs action), then alphabetical.
- [ ] Full names (no "Notify"/"Media"/"Gateway"), value line under each name, rounded corners, 2.5° gaps.
- [ ] search segment red tint + red text + "↑"; all others grey.
- [ ] Centre: "1" (64 px light), "need action", "of 8 in view"; caption "As of 30 Oct · needs action first, clockwise".
- [ ] Click segment → selected (inverted fill), centre shows name/region/"Show all", URL `service=`.
- [ ] Click centre → back to all. Arrow keys move between segments. Loading shows the 14 px spinner.

**Brief (§4)**
- [ ] Scope line "All services · 24–30 Oct vs 17–23 Oct".
- [ ] Headline "search is getting worse." 36 px / 600; "search" clickable.
- [ ] Reason "Since 21 Oct · errors 0.84% → 2.70% · p95 336 ms → 1.1 s".
- [ ] Moving the period changes numbers + chart, not the headline; "Reset" appears.

**Numbers (§5)**
- [ ] Error rate 0.60% chip "↑ from 0.35%"; p95 245 ms chip "↑ from 135 ms"; Spend $568 chip "+2% · was $558".
- [ ] Chips red only when crossing thresholds; spend chip always neutral.
- [ ] Tabs: selected bar 2 px; arrows move; switching updates chart + ring values; URL `metric=`.

**Chart (§6)**
- [ ] All: 8 thin grey lines + search red 2 px with end label. Single: line + dashed "normal" line.
- [ ] Gap at web-gateway 19 Oct. ◆ markers under note days. Labels 1 / 16 / 30 Oct; max label top-left.
- [ ] Period band with two handles; drag moves/resizes/draws; keyboard slider works and keeps focus
      while data refreshes; refresh never blanks the chart.
- [ ] Crosshair + tooltip (surface, hairline, radius 8, no shadow), flips at edges.

**Footer (§7)**: `<details>` "6 data issues handled"; 4-column rows; all six listed.

**Flow (§8)**: quiet day 0 clicks; problem day 0 clicks to know, 1 click to see the shape.

**Evaluation (§11)**: every row of the table in UX §11 is true in the repo.

## 5. Fix loop (repeat until §4 all pass)
1. Read `.codex-runs/<round>.out.md`. Run `npm test`, `npm run check:ui`; look at the screenshots
   (`.codex-runs/shots/`) and take any extra ones needed (e.g. selected state, tooltip, dark).
2. List every failing §4 item, concretely: what's on screen vs the UX.md line it breaks, and the fix.
   Example: "Ring segment labels are rotated; UX §3 says horizontal, centred on mid-radius."
3. Write `.codex-runs/fix<N>.md`: "Fix exactly these items, change nothing else, re-run npm test and
   check:ui, final message ≤150 words." Paste the list. Run the Builder command.
4. Log any new decision in decisions.md (who, what, why). Repeat.
5. When all pass: one Astra read-only review of the diff (≤250 words). Fix what's accepted; log
   accepted/rejected with the reason.

## 6. Finish
- [ ] `git add -A` (`.codex-runs/` stays ignored) and commit with the Co-Authored-By line.
- [ ] Secret scan: `git ls-files | xargs grep -nIE "AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|ghp_|PRIVATE KEY"`
      must print nothing. (The owner's ~/.codex/config.toml holds an AWS key in shell env; make sure it
      never lands in a file.)
- [ ] **Ask the owner before `git push`**: the repo is public.
- [ ] docs/SUBMISSION.md "How did you use the coding agent?" must say that Claude orchestrated Codex
      (specs + decisions), Codex wrote the code, and Astra + a Claude agent reviewed. The owner submits
      the form and ticks the own-work box themselves, after a walkthrough of the code.
- [ ] Optional cleanup on the owner's OK: delete branch `phase2-codex-late-output`.

## 7. Data facts to sanity-check any UI against (real file, as of 30 Oct)
241 raw rows → 239 clean, 6 issues: duplicate payments-api 12 Oct; `Payments-API` 19 Oct quarantined
(probably web-gateway); web-gateway missing 19 Oct; search cost −130.28 on 9 Oct → null; p95 null for
media-resize 5 Oct and auth-api 15 Oct. Only search is "worse": onset 21 Oct, error rate
0.84% → 2.70%, p95 336 ms → 1.1 s (24–30 Oct vs 17–23 Oct). Weekend traffic dips about 45%; that's normal.
