# Submission draft

Repository: https://github.com/khatriadbhut/safeai-ops-dashboard

The repository is public; its README was verified accessible without authentication. A live deployment
is not included: the brief accepts a public repository alone. This draft is not a submitted application.

## What did you build?

A dependency-free operations dashboard with a small Node API, service/region filtering, a shared date-range timeline, and daily charts. It flags search's regression and makes duplicates, missing data, and uncertain spend comparisons visible.

## How did you use the coding agent?

I used Codex for implementation and tests against a written brief and UI spec, then ran independent data checks and Astra review. Review caught misleading “steady” labels for short ranges and apparent savings from missing cost data; those behaviours were corrected and covered by regression tests.

## What would you change with more time?

I would validate the alert thresholds with an operations lead using a longer incident-labelled history, especially how incomplete data should affect confidence.

## Before submission

Review the running app and these answers, publish a public repository or working link, and verify that it opens without authentication. The applicant should confirm the own-work declaration and be able to explain the implementation. Final employer submission remains with the applicant.
