# Review and verification

Verified on 4 December 2026, Node 22.22.3.

## Automated checks

`npm test`: **93 passed, zero failed**. These cover the cleaner, metrics, and HTTP API, including malformed input, duplicate/conflicting records, date coverage, immutable filters, onset detection, source notes, static file boundaries, and missing-cost comparisons.

An independent read-only agent reconstructed the accepted dataset and reconciled **3,255 inclusive range/filter combinations** against an arithmetic oracle. Full totals: 44,229,319 requests, 167,518 errors, and $16,713.25 reported spend. Cleaning retains 239 of 241 rows and exposes six notes.

## Browser checks

The in-app browser connection failed before opening a page. Local checks instead used the installed Playwright library and Chrome in an isolated, temporary headless session. No runtime or test dependencies were added to the application. Ten check groups passed with no uncaught page errors:

1. Default eight-service dashboard, search alert, and expected headline error rate.
2. One-click service charts, expanded-state URL persistence after reload, and Escape to clear.
3. Region filtering, no-match state, typing a slash inside the field, and the clear button.
4. Cost sorting with flagged rows pinned; keyboard movement and resizing of the date band.
5. One-day ranges visibly unassessed, unavailable costs, and all six source notes accessible.
6. Invalid date links recover through Reset dates without losing the filter.
7. A simulated API error hides stale data; Retry restores the view.
8. Pointer dragging moves the range by two days.
9. No horizontal overflow at 320, 375, 639, 768, 1024, or 1440 pixels, including expanded charts.
10. Dark-theme text palette exceeds 4.5:1 contrast against the page background; reduced-motion styling is present.

Desktop, dark, and 375-pixel expanded-service screenshots were visually inspected. Browser scripting is a local verification aid and is not required to run or test the delivered app.

## Review resolutions

Astra's final verdict: **implementation approved, no remaining release blocker** after the fixes below,
all 93 automated tests, the browser results, and regenerated desktop/mobile/dark screenshots.

Astra reviewed the implementation and documentation. The following findings were accepted:

- Do not label a service steady if its current or comparison window has fewer than four available days. Omit the action count when no services were assessed; otherwise use the assessed count.
- Do not count an entirely unreported service's spend as zero or use it to suggest fleet savings.
- Distinguish filtered period status from the current fleet alert in visible copy.
- Explain that the displayed period latency is the request-weighted mean of daily p95 values.
- Describe a missing full preceding comparison window precisely, and offer date reset for invalid shared links.
- Include run/test instructions, data decisions, agent use, and one concrete improvement in the README.

The independent data check also found that the exact service filter was validated but ignored by the view endpoint; it now intersects search consistently.

## Verification limits

This is a fixed-fixture local take-home, not a production ingestion service. Manual screen-reader testing and physical-device touch testing were not performed. Browser checks used Chrome rather than a cross-browser matrix. No claim is made that the weighted daily p95 is a combined percentile. The public repository README was verified accessible without authentication after publication. Employer submission remains pending with the applicant.
