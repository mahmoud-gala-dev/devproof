# Phase 3 — Visual tour editor

Status: spec.

## Goal

Build a tour without writing JSON: a live page preview, click-to-add hotspots, drag to reorder,
edit the copy, position the tooltip, tune the spotlight, attach screenshots and audio, set
durations, define branches, preview, undo, redo, and see version history.

## Depends on

Phase 1 (model, player, content hash) and phase 2 (a scan to pick elements from).

## In scope

- `apps/dashboard/src/pages/TourEditor.tsx` and components under `apps/dashboard/src/components/tour/`:
  step list (drag to reorder, `@dnd-kit`), step inspector (title, description, route, selector,
  tooltip position, spotlight radius/colour, duration, action vs. explanation, expected action,
  completion condition), locale switcher (`en` / `ar`), preview pane.
- Live preview: an `<iframe>` of the project's authorized URL, same-origin only when the target
  allows it; when it does not, the pane falls back to the step's screenshot with a visible
  "static preview" label — never a fake live view.
- Element picker: a small script injected into the preview frame (when same-origin) that
  highlights the hovered element, returns the selector and accessible name on click, and writes
  it into the selected step.
- Undo/redo over the editor's own state (bounded stack of 50), and a "discard changes" that
  restores the server version.
- Version history: list of `tour_versions` with author, time, status and content hash; "create
  draft from this version"; read-only view of an old version.
- Screenshot attachment per step (from the scan or an upload), audio attachment (phase 5).
- Save is explicit, sends `expectedContentHash`, and shows the `409` conflict as a human message
  with "reload the newer version" rather than a silent overwrite.

## Out of scope

AI generation, narration generation, publishing.

## Tests

- Unit: reducer for add/move/edit/delete step, undo/redo, dirty-state tracking.
- Integration: save with a stale hash → `409`; save with the right hash → new `content_hash`, new
  `tour_versions` row only when the version is frozen.
- Component tests (`apps/dashboard` is not currently under vitest's include list — this phase
  adds `apps/dashboard/test/**/*.test.tsx` to `vitest.config.ts` with a jsdom environment, a
  documented change to the shared config).
- E2E: pick an element in the preview iframe of the fixture app, add it as a step, reorder two
  steps, save, reload, and find the same order.

## Acceptance criteria

1. A tour with five steps is built entirely in the UI, with no JSON editing, and plays back
   identically in the player.
2. Dragging a step persists its new position after a reload.
3. Undo after a delete restores the step with its selector and copy intact.
4. Saving from a stale editor produces a `409` and no data loss on either side.
5. The editor refuses to save a step with an empty selector and an empty screenshot, and says
   which step.
6. A preview of a cross-origin target shows the static screenshot with the label; it never
   presents a stale screenshot as live.
7. Switching the locale to `ar` edits the Arabic copy without touching the English copy.
8. Version history shows every version with its hash, and "create draft" from an older version
   does not mutate the older version's rows.
9. `pnpm -r build` and `pnpm test` are green, including the new dashboard component tests.

## Risks

- The element picker inside an iframe needs same-origin; when the target is a different origin
  the user must paste a selector manually. This is a real limitation and is stated in the UI.
- jsdom cannot run Driver.js; component tests cover the editor's state, and the player is proven
  in Chrome by the E2E test instead.
