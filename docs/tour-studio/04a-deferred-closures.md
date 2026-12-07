# Closing the deferred list (phases 2, 3, 4)

Same branch as phase 4 (`feat/tour-studio-phase-4`), stacked on phase 3. Nothing merged.

## Closed here

| Item | What was built | Proof |
| --- | --- | --- |
| Element picker inside the preview iframe | `apps/dashboard/src/lib/picker.ts`: `selectorForElement` scores test id > id > aria-label > role > CSS path and only returns a selector that matches one element; `attachPicker` listens for one click inside a same-origin document, swallows it and hands back the selector. `PreviewPane` shows a "Pick element" button in live mode and wires the pick into the step's selector in `TourEditor`. | `apps/dashboard/test/picker.test.tsx` (5) |
| Editor strings in i18n | Every string in `TourEditor`, `StepList`, `StepInspector` and `PreviewPane` now comes from `t('editor.*')`, with English and Arabic entries. | the existing editor tests now run inside `I18nProvider` and still pass |
| "Create a draft from this version" | Each non-DRAFT row in the version history has a button that calls `POST /tours/:id/versions` and reloads the editor onto the new draft. | wired in `TourEditor`; the API path was already covered by the tour tests |
| Scan status in the tours list | The tours list header shows the latest scan run's status, page count and element count, or "no scan yet". | `apps/dashboard/src/pages/Tours.tsx` (`data-testid="scan-state"`) |
| Scanner `probeInteractions` click loop | `ScannerPage.probe` on the interface, `ScanOptions.probeInteractions` / `maxProbes`, the crawl clicks safe controls only (buttons, links, inputs, summaries; never a destructive one) and records `{name, selector, outcome, detail}` with `outcome` in `dialog | navigated | changed | no-change`. The Playwright adapter clicks, dismisses a dialog, goes back after a navigation, and the local agent passes the flag through and reports how many probes ran. | `packages/tour-scanner/test/scanner.test.ts` +5 |

## Not closed

- **Dragging with a real pointer is still unverified.** dnd-kit's pointer and
  keyboard sensors do not activate in jsdom: `PointerEvent` is not implemented,
  layout is zero and the sensor never leaves its pending state, so a test that
  dispatched the full sequence reported no move. The honest fix is a real browser
  driving the editor page, which is the next item below; a jsdom test that
  asserted a move would have been a test of nothing.
- **The editor page has not been opened in a real browser and has no
  screenshot.** Chrome is present in this environment (`/usr/bin/google-chrome`)
  and `playwright-core` ships with the scanner, so the remaining work is a harness
  that serves the built dashboard and stubs `/api/v1/**`, not a new dependency.
  That harness is not in this branch.
- Per-step screenshot and audio attachment (phase 5 owns audio).
