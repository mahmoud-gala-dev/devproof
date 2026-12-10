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

## Closed in the browser

| Item | How | Result |
| --- | --- | --- |
| Drag with a real pointer | `apps/dashboard/scripts/tour-editor-browser-check.mjs` serves the built dashboard, stubs `/api/v1/**` at the network layer, opens `/tours/tour-1` in headless Chrome and drags the first step onto the second with `mouse.move` / `mouse.down` / six `mouse.move` steps / `mouse.up`. | the order really changed: `[Start here, Your numbers, Export]` became `[Your numbers, Start here, Export]`, the badge read "Unsaved changes", no page errors, screenshot written |
| The editor page in a real browser | the same script | `/downloads/tour-editor-browser.png`, 1440x1100, the steps, the preview, the inspector and the version history all rendered |

The harness runs with `node apps/dashboard/scripts/tour-editor-browser-check.mjs` and exits
non-zero when the order did not change, so it cannot pass by accident. It needs a built
dashboard, Chrome, and `playwright-core`, which the scanner already depends on: no new
dependency was added. It proves the page and the drag in a browser; it does not prove the API,
because the API is stubbed.

## Not closed

- Per-step screenshot and audio attachment (phase 5 owns audio).
