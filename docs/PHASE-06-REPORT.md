# Phase 06 - Visual Demo Studio (screenshots, video) and authenticated runs

## What was built

| Piece | File |
| --- | --- |
| Browser launch, shared by capture and recording | `packages/demo-studio/src/browser.ts` |
| Real screenshot capture (full page or selector) | `packages/demo-studio/src/screenshot.ts` |
| Real WebM recording of a scripted session | `packages/demo-studio/src/video.ts` |
| Agent handlers `SCREENSHOT_CAPTURE`, `VIDEO_RECORDING` | `apps/local-agent/src/handlers/capture.ts` |
| Optional sign-in for browser test runs, and an explicit auth-wall result | `packages/qa-engine/src/browser-runner.ts` |
| Strict capture payload (no command field) | `packages/agent-protocol/src/registry.ts` |

## Real output

```
claimed SCREENSHOT_CAPTURE (901601a4-...)
reported COMPLETED: captured 1440x900 ... to /tmp/devproof-artifacts/<project>/screenshots-*/dashboard.png
  file on disk: 24K PNG

claimed VIDEO_RECORDING (3fc40d02-...)
  recording http://127.0.0.1:5173 at 1280x720
reported COMPLETED: recorded 6169 ms of browser session (106858 bytes) to .../page@e075b0c5....webm
  file on disk: 105K WebM
```

## Authenticated responsive run

Without credentials the run is no longer counted as a layout failure:

```
RESPONSIVE BLOCKED {'BLOCKED': 1}
    / @ 375px BLOCKED authentication required: this app answered 401/403 and no
      credentials are configured for the project, so the layout was never seen
```

With credentials in the job payload (`auth: { email, password, loginPath }`), the
runner signs in once, reuses the session for every viewport, and the result is
about the layout:

```
RESPONSIVE FAILED {'PASSED': 3, 'FAILED': 2} 11302 ms
    / @ 320px FAILED horizontal overflow: content 596px wide in a 320px viewport
    / @ 375px FAILED horizontal overflow: content 596px wide in a 375px viewport
    / @ 768px PASSED
    / @ 1024px PASSED
    / @ 1440px PASSED
```

That is a real finding: the dashboard's content is 596px wide, so it overflows on
phones. It was invisible while every viewport failed on the login wall.

## Not done yet

- Dashboard views for tests, screenshots and videos. The runs and the media exist
  and are readable on the agent machine, but nothing renders them in the product
  and no artifact upload endpoint exists, so media cannot be previewed from the
  browser yet.
- Runs are readable over `GET /projects/:id/tests`.
