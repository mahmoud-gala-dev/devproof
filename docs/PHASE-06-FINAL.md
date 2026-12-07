# Phase 06 - final: artifact upload, product views, and a green responsive check

## Artifact pipeline

Agent captures a file -> `POST /api/agent/artifacts` (base64, 40 MB route limit) ->
`LocalFsStore` (content addressed by sha256) -> `artifacts` row -> served at
`GET /api/v1/artifacts/:id/file`. The dashboard lists them at
`GET /projects/:id/artifacts`.

Real run output:

```
  uploaded 5 artifact(s)
reported COMPLETED: RESPONSIVE: PASSED - 5 case(s) {"PASSED":5}
  uploaded 1 artifact(s)
reported COMPLETED: captured 1440x900 (24073 bytes) to .../overview.png
  uploaded 1 artifact(s)
reported COMPLETED: recorded 5819 ms of browser session (96941 bytes) to .../page@67b4ee2c....webm
```

## Product views

- `/qa` (Testing): each run with kind, environment, status badge, duration, the
  per-status counts, and every case with its duration and failure message.
- `/demo-studio` (Visual demo studio): the videos play in place and the
  screenshots render as a grid, both served from the artifact URL.

Screenshots of the two views: `docs/screenshots/qa.png`, `docs/screenshots/demo-studio.png`.

## The 320px overflow, fixed

The overview page's chart card kept its intrinsic width: a recharts SVG inside a
grid child with `min-width: auto` grew the card to 580px in a 320px viewport.
Fix: `min-w-0` on the grid children and the card, plus a CSS rule that lets
`.recharts-responsive-container` and `.recharts-wrapper` shrink.

Before, with credentials:

```
RESPONSIVE FAILED {'PASSED': 3, 'FAILED': 2}
    / @ 320px FAILED horizontal overflow: content 596px wide in a 320px viewport
    / @ 375px FAILED horizontal overflow: content 596px wide in a 375px viewport
```

After:

```
RESPONSIVE PASSED {'PASSED': 5, 'FAILED': 0}
   / @ 320px PASSED 1822 ms
   / @ 375px PASSED 1564 ms
   / @ 768px PASSED 1476 ms
   / @ 1024px PASSED 1542 ms
   / @ 1440px PASSED 1654 ms
```

## Known gaps

- The capture payload has no auth block yet, so a `SCREENSHOT_CAPTURE` of an
  authenticated page records the login screen (visible in `overview.png`). The
  test-run payload does support auth; capture should reuse it.
- Runs and artifacts are listed per project with a project picker; there is no
  cross-project view yet.
