# Security and privacy model

Status: design. Every rule below is an acceptance criterion somewhere in phases 1–8; this page
exists so the rules are readable in one place.

## What is being protected

1. The customer's application, which DevProof will drive with a real browser.
2. The customer's data, which the browser will see while scanning and recording.
3. The client's portal, which is a public-ish URL protected only by a token and an optional
   password.
4. The organization's boundary: one tenant's tours must never be visible to another.

## Threats and the answer to each

| Threat | Answer | Where |
| --- | --- | --- |
| Scanning something the user does not own | Folder must be inside `agent_folders`; URL must be a recorded project source; private ranges refused at connect time | `apps/local-agent/src/executor.ts`, phase 2 |
| Scanning drives destructive actions | The scanner only navigates and reads; optional interaction probing refuses any control whose name matches delete/remove/pay/buy/submit/send/publish | phase 2 |
| Credentials captured in evidence | Password fields, token-shaped fields and `[data-devproof-redact]` elements are excluded from extraction and masked in recordings; a capture containing a password value is refused | phases 2, 6 |
| XSS through scanned content | Every string extracted from a foreign page is treated as text: rendered with `textContent`, never `dangerouslySetInnerHTML`; selectors are validated against a whitelist grammar before being used in `querySelector` | phases 2, 3 |
| rrweb replay as an XSS vector | Replay runs in a sandboxed, same-origin page DevProof serves, with a CSP that forbids inline script and remote script; the recording is data, not code | phase 6 |
| A stolen publishable key | The key is public by nature; it only reads published tour config, is bound to an `allowed_origins` list, can be revoked, and never grants write access | phase 6 |
| Event spam / storage exhaustion | Per-session event cap (500), per-IP rate limit on the public event route, batching, and a size cap per event | phases 6, 8 |
| Cross-organization leak | Every query filters by `organization_id`; another org's id returns `404`, not `403`, exactly as the rest of the API does | phases 1–8 |
| Publishing unapproved or unvalidated content | `verifyApproval()` binds an approval to exact content hashes and an expiry; publish also requires the latest validation to be `PASSED` at the same hash | phases 7, 8 |
| Stale version keeps serving after an edit | The portal serves `tour_publications` rows pointing at immutable versions; a new draft does not change what a client sees until it is approved and published | phase 8 |
| Customer text sent to a third party | Narration sends step scripts to the TTS provider. The UI names the provider, shows the character count and the cost before sending, and the feature is optional | phase 5 |
| Analytics becoming surveillance | No IP, no user-agent string, no cookie, no portal access id, no free-text field; only session id, locale, device class and step outcomes | phases 1, 8 |

## Browser isolation

Each scan and each validation opens its own `BrowserContext` with no storage state shared
between runs, a fresh profile directory, and a hard timeout. The context is closed in a `finally`
block, so a failed run cannot leave a logged-in session behind. This mirrors what
`packages/qa-engine/src/browser-runner.ts` already does, extended with an explicit context per
run instead of one page per run.

## Data kept, data not kept

Kept: tour definitions, versions and hashes, scan evidence (redacted), screenshots, recordings
(redacted, capped), narration audio, validation results, session and event rows without personal
data, publications and approvals.

Not kept: form values, password or token values, cookies, IP addresses in tour analytics,
browser user-agent strings in tour analytics, the content of any field the scanner was told to
ignore.

## What this model does not solve

- A malicious customer application could still show DevProof's scanner a page designed to look
  like something else. The validation engine reports what it saw; it does not certify the app.
- A recorded demo is a recording. It cannot be treated as evidence that the live app behaves the
  same way today, which is why the banner is permanent and the mode is stored per publication.

## Recordings: internal by default (owner's rule, 2 Dec)

The owner set four rules for recordings and for anything a client can reach. They are acceptance
criteria for phases 7 and 8, not preferences:

1. **Internal by default.** A recording is visible to the organization that made it and to nobody
   else. It reaches a client only through an explicit publish action the user takes, with the
   approval that publish already requires. There is no default-share path, no "anyone with the link"
   fallback, and no automatic publication when a recording is created.
2. **A dead link returns nothing.** A portal link that is expired, revoked, or bound to a
   publication that was revoked must not return the recording file, its bytes, or a signed URL to
   it. The test for this is part of the phase: an expired token and a revoked publication each get
   their own case, and each asserts that no recording content comes back.
3. **A full preview before publish.** The user can watch the whole recording before publishing it,
   in the same view that publishes it, and the publish action says which recording and which
   version it will expose.
4. **The report states the limits of redaction.** What the build verifies is that password field
   values and elements marked for redaction do not appear in a recording. It does **not** verify
   that everything else on the page is safe: visible text, images, avatars, customer names, order
   numbers and anything else the page happened to render are captured as they were, and may be
   sensitive. Every phase report that touches recordings says this plainly, and the publish screen
   says it too, before the user approves.

**Where rules 1 and 2 are proven today.** `apps/api-server/test/portal.test.ts` holds two tests
that cover the file path a client actually reaches:

- "never publishes a recording to a portal, even when an approval covers its hash": a recording
  pushed as kind `OTHER` / `replay.json` is refused with `KIND_NOT_CLIENT_VISIBLE` although an
  approval covers its hash, and asking for it by artifact id does not return its bytes.
  `NEVER_CLIENT_VISIBLE_KINDS` in `packages/portal/src/policy.ts` is the rule behind it.
- "serves no file bytes through an expired or a revoked link": the file route answers
  `ACCESS_EXPIRED` and then `ACCESS_REVOKED` with no bytes of the approved snapshot in either body.

What those tests do not cover yet: a tour publication in `RECORDED` mode (that path is phase 8),
and the full preview before publish (rule 3), which has no screen yet.
