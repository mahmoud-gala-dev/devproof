# Tour Studio — design and phase specs

This folder is the design of the Interactive Product Tour Studio: a plan, not a build. No feature
code exists yet, and nothing here is merged.

Read in this order:

| File | What it answers |
| --- | --- |
| [`00-INTEGRATION-PLAN.md`](./00-INTEGRATION-PLAN.md) | What the platform already is, where the studio attaches (file by file), the twelve places the specification and the code disagree, the data model, the API surface, the SDK shape, the jobs, and the phase map |
| [`01-phase-1-model-and-player.md`](./01-phase-1-model-and-player.md) | Tour tables, migration, and the Driver.js player |
| [`02-phase-2-project-scanner.md`](./02-phase-2-project-scanner.md) | The Playwright scanner, on the local agent |
| [`03-phase-3-visual-editor.md`](./03-phase-3-visual-editor.md) | The visual editor, drag and drop, undo, version history |
| [`04-phase-4-ai-tour-generator.md`](./04-phase-4-ai-tour-generator.md) | Generation grounded in scan evidence, never invented features |
| [`05-phase-5-voice-narration.md`](./05-phase-5-voice-narration.md) | Arabic and English narration, and the audio gap in the artifact store |
| [`06-phase-6-sandbox-and-recorded.md`](./06-phase-6-sandbox-and-recorded.md) | The SDK, publishable keys, sandbox mode, rrweb recordings |
| [`07-phase-7-validation-engine.md`](./07-phase-7-validation-engine.md) | Nine checks, and the rule that an untested tour is never "verified" |
| [`08-phase-8-portal-and-analytics.md`](./08-phase-8-portal-and-analytics.md) | The portal section, publication gate, and privacy-conscious analytics |
| [`09-security-and-privacy.md`](./09-security-and-privacy.md) | The threat model in one page |
| [`10-open-decisions.md`](./10-open-decisions.md) | The ten decisions that need an answer, with the default for each |

## The three constraints that shaped this plan

1. **The API server does not drive browsers in this product.** Every existing browser capability
   lives in the local agent. The scanner and the validator follow that, so both need a paired,
   online agent — and the UI has to say so instead of pretending.
2. **Nothing is reported that was not observed.** A validation that could not run is `BLOCKED`,
   never `PASSED`. A tour with no validation cannot be published. A tour that was not recorded is
   never presented as live.
3. **Publishing goes through the approval engine that already exists.** A `PUBLISH_TOUR` approval
   is bound to the version's content hash, so an edited tour cannot ride on an old approval.

## What was verified before writing this

At `7c615eb`: `pnpm install --frozen-lockfile`, `pnpm -r build`, `pnpm test` → 33 files, 248
passed, 5 skipped. A real Chrome (157.0.8103.78) driven by `playwright-core` on this machine,
with a mobile viewport, an `aria-label` read and a screenshot captured. And, by running it, that
`assertUploadAllowed` rejects `audio/mpeg` today. Details and the full list of what is *not*
verified are in section 0 of the integration plan.
