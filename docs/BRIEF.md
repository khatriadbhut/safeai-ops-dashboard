# Brief (from the hiring task)

An operations lead has thirty days of usage data for eight services, and ten minutes each
morning. Build the page they open first. The data has a few rough edges: handle the ones
you notice and say what you did.

Core: a small API that serves the data and a page that shows it; two or three numbers that
help someone decide something; a filter by service.
Stretches (optional): date range filter and search; something the page points out on its
own (e.g. a service getting worse); a test for the data handling.
Must: one command to run it, a test or two, a README we can follow, one thing you'd change.
Public repo, no secrets. Aim for about an hour of work.

Data: data/service-usage.json, an array of
{date, service, region, requests, errors, p95_ms, cost_usd}.
