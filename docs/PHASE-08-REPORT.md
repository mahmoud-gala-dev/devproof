# Phase 08 - Report engine

## Real run

```
== generate report
action CREATED version 1 readiness NOT_READY bytes 4711
# Nile Storefront - Delivery Report
Client: Nile Retail Group
Prepared by: DevProof Studio
## 1. Executive summary
- The static analysis read 1351 files in 95 directories and identified 10 technologies and 6 routes.
- 7 test run(s) are recorded; the most recent is RESPONSIVE with status PASSED.
- Delivery readiness: NOT_READY. 3 run(s) failed: RESPONSIVE, RESPONSIVE, RESPONSIVE
== exports
md=200 bytes=4711 / html=200 bytes=6980 / pdf=200 bytes=40412
file: PDF document, version 1.4, 4 pages
== second generate with the same data
action UNCHANGED version 1
```

## Sections
Executive summary, project overview, technical summary, technology stack, QA
results, test failures, screenshots, demo videos, performance measurements,
security findings, recommendations, delivery readiness, plus custom sections.
Formats: markdown, HTML, PDF. Branding: company, client, version, prepared by,
report date.

## Honesty rules
- Every number is read from test_runs, test_results, artifacts or the stored
  analysis. Nothing is estimated.
- Performance is written as "Not measured" unless real durations exist.
- Delivery readiness is a rule, not a score, and lists its reasons.
