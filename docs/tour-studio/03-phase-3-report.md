# Phase 3 report: the visual editor

Branch `feat/tour-studio-phase-3`, stacked on phase 2. PR 4 is a draft. Nothing merged.

## What was built

| Piece | Where |
| --- | --- |
| Editor state machine (no React, no DOM) | `packages/tour-core/src/editor.ts`, entry `@devproof/tour-core/editor` |
| Step list with drag to reorder | `apps/dashboard/src/components/tour/StepList.tsx` (`@dnd-kit`) |
| Step inspector, per locale | `apps/dashboard/src/components/tour/StepInspector.tsx` |
| Preview pane with a static fallback | `apps/dashboard/src/components/tour/PreviewPane.tsx` |
| The editor page, save/undo/redo/discard, version history | `apps/dashboard/src/pages/TourEditor.tsx`, route `/tours/:tourId` |
| Every version of a tour | `TourService.listVersions`, `GET /api/v1/tours/:id/versions` |
| Dashboard component tests | `apps/dashboard/test/tour-editor.test.tsx`, jsdom |

New dependencies, approved before adding: `@dnd-kit/core`, `@dnd-kit/sortable`,
`@dnd-kit/utilities` in the dashboard, `jsdom`, `@testing-library/react`,
`@testing-library/dom` as dashboard dev dependencies. `vitest.config.ts` now
includes `apps/dashboard/test/**` with a jsdom environment for that path only.

## The editor does not compute the content hash

The first version imported `contentHash` from `@devproof/tour-core`, which pulls
`node:crypto`, and the dashboard bundle failed:

```
"createHash" is not exported by "__vite-browser-external", imported by packages/tour-core/dist/canonical.js
```

The editor only needs to know whether the draft differs from what it loaded, so it
now keeps a canonical signature of the draft and passes the server's
`contentHash` through untouched. The hash stays a server-side fact.

## Behaviour worth naming

- Save sends `expectedContentHash` and shows a `409` as a sentence: nothing was
  overwritten, reload and redo the edit. It never overwrites silently.
- Undo goes back to clean when the edits are undone, because dirty is compared
  against the signature that was loaded, not against the previous edit.
- The preview never pretends: a cross-origin or unknown target renders the static
  pane with a label and says the element picker is unavailable there.

## Tests

```
npx vitest run packages   →  27 files, 208 passed, 5 skipped (213)
npx vitest run apps       →  14 files, 126 passed (126)
pnpm --filter @devproof/dashboard build  →  built
```

Phase 2 was 39 files, 319 passed, 5 skipped (324). Now 41 files, 334 passed, 5
skipped (339).

- `packages/tour-core/test/editor.test.ts` (9): insert after a position, reorder
  and renumber, undo restores a deleted step with its selector and copy, redo and
  the dropped redo branch, the 50-entry history bound, the payload carries the
  loaded hash, discard, and back-to-clean on undo.
- `apps/dashboard/test/tour-editor.test.tsx` (6, jsdom): the step list renders and
  reports delete, the inspector edits only the locale it shows (Arabic value
  stays, English untouched), a step with no selector says it cannot be saved, and
  the preview labels a cross-origin target static while a same-origin one gets a
  real frame.

## What was not verified

- The element picker inside the preview iframe is not built. The pane explains
  that a selector must be pasted when the target is cross-origin; the same-origin
  picker is still to do.
- No browser test of the editor page itself: the components are covered in jsdom,
  and drag-and-drop is wired but not driven by a real pointer in a test.
- The editor page was typechecked and bundled, not opened in a browser.
- Screenshot attachment per step and audio attachment are not in this branch.
- The editor's own strings are English literals; they are not in the dashboard's
  i18n dictionaries yet.
- "Create draft from this version" is not wired in the history panel; the panel
  lists versions with their hash and status.
