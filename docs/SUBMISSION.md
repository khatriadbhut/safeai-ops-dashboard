# Submission draft

Repository: https://github.com/khatriadbhut/safeai-ops-dashboard

Live dashboard: https://safeai-ops-dashboard-pink.vercel.app

The repository and production dashboard are public. The dashboard was deployed through the Vercel
CLI. This draft is not a submitted application.

## What did you build?

A zero-dependency Node API and one-page dashboard. A plain sentence and a service ring say what needs attention (search, worsening since 21 Oct); three metric cards with daily charts and a pickable period, a worst-first ranking, and service/region search back it up. The six data problems are listed with what was done about each.

## How did you use the coding agent?

Claude orchestrated: it profiled the data, wrote the specs (docs/UX.md) and decisions.md, and checked every round with tests and screenshots. Codex (gpt-6.1-sol) wrote all the code and tests; gpt-6-astra and a Claude agent reviewed it. I made the UI calls and threw away three UI versions (a day-by-service grid, a status-only ring, a light ring layout) before the final glass one. Profiling the data caught a mislabelled row that would have counted against the wrong service; review caught a keyboard focus bug and a misleading coverage note. Each was fixed with a test.

## What would you change with more time?

I would validate the alert thresholds with an operations lead using a longer incident-labelled history, especially how incomplete data should affect confidence.

## Before submission

Review the running app and these answers, publish a public repository or working link, and verify that it opens without authentication. The applicant should confirm the own-work declaration and be able to explain the implementation. Final employer submission remains with the applicant.
