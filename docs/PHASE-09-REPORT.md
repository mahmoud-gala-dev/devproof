# Phase 09 - Approval engine

## Real run

```
== policy
RUN_TESTS POLICY_CONTROLLED LOW / RECORD_DEMO POLICY_CONTROLLED LOW
UPLOAD_ARTIFACT POLICY_CONTROLLED MEDIUM / GENERATE_AI_CONTENT POLICY_CONTROLLED MEDIUM
PUBLISH_REPORT MANDATORY HIGH / PUBLISH_VIDEO MANDATORY HIGH
SHARE_DOCUMENTATION MANDATORY HIGH / MODIFY_SOURCE MANDATORY HIGH
DELETE_FILES MANDATORY HIGH / CHANGE_CONFIGURATION MANDATORY HIGH
== request approval for the client document hash
PENDING HIGH
== verify before decision -> {"valid":false,"reason":"NOT_APPROVED","detail":"approval status is PENDING"}
== approve -> APPROVED 2 events
== verify same hash -> {"valid":true,"approvalId":"0b3e9d66-..."}
== verify after the content changes -> {"valid":false,"reason":"CONTENT_CHANGED","detail":"the content changed after approval, so the approval is void"}
== expiry sweep on a 1 hour approval -> {"expired":0}
```

## Rules
- Three permission levels per operation; an unknown operation is MANDATORY.
- An approval stores the content hashes it covers. Editing the content voids it.
- Expiry is never consent: a due approval becomes EXPIRED and cannot be verified.
- Every action is written to approval_events (created, approved, rejected,
  cancelled, changes requested, expired).

## Tests
`pnpm vitest run packages/approvals` - 7 passed: policy levels, unknown
operation, valid binding, changed content, expired, undecided, and an approval
that binds to nothing.

## UI
Sidebar badges were stale: Documentation, Reports, QA, Demo studio, Analyzer and
Approvals are built, so they no longer carry the "Part 2" badge; AI, Portals and
the rest still do. The footer now reads "Phase 09 - Part 2 in progress".
