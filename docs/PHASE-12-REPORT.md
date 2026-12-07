# Phase 12 - Client portal

## What exists
- apps/client-portal: a separate client-facing application (its own Vite app,
  port 5174, no dashboard code, no session cookie of its own). It reads the link
  token from /p/<token>, shows the introduction, the feature showcase, screenshots,
  demo videos, documentation and approved reports, delivery notes and contact, and
  switches between English LTR and Arabic RTL.
- packages/portal: the policy (portal state, link state, what a client may see)
  and the service (branding, publishing, links, passwords, access log).
- API, owner side: POST /projects/:id/portals, GET /client-portals,
  GET/PATCH /client-portals/:id, POST /client-portals/:id/publish,
  POST/GET /client-portals/:id/access, POST .../access/:accessId/revoke,
  POST /client-portals/:id/revoke, GET /client-portals/:id/visits.
- API, client side (separate namespace, no session): GET /api/portal/:token,
  POST /api/portal/:token/unlock, GET /api/portal/:token/file/:fileId,
  GET /api/portal/:token/logo.
- Dashboard: /portals is a real page now (create a draft, publish approved
  artifacts, issue a link, revoke), not a placeholder.

## Rules the code enforces
- Only approved content: publishing requires an APPROVED, unexpired approval whose
  content hashes include the file's hash. Anything else is refused with
  NOT_APPROVED, and logs or unclassified files are refused with
  KIND_NOT_CLIENT_VISIBLE even when an approval covers their hash.
- The portal serves an approved snapshot copied at publication time. Regenerating
  the original artifact afterwards does not change what the client sees; the
  download still returns the approved bytes and the approved hash.
- Links: a unique opaque token, stored only as a hash. Expiry and revocation are
  checked on every request; a dead link answers 403 (ACCESS_EXPIRED,
  ACCESS_REVOKED, PORTAL_EXPIRED, PORTAL_REVOKED), and revocation is answered
  before the password question so a dead link never looks merely locked.
- Password: optional, hashed with scrypt, and a correct password issues a 12-hour
  session; a wrong one is recorded as PASSWORD_INVALID.
- Every open attempt is logged with outcome and reason, granted or denied.
- The client payload is assembled field by field: no storage keys, no local paths,
  no environment, no internal ids beyond the file ids the client calls back with.

## Tests
- packages/portal: 10 policy tests passing.
- apps/api-server/test/portal.test.ts: 10 integration tests against the real API
  and database, covering: draft portal refuses to open, unapproved publish refused,
  log never published, approved publish + client open, approved snapshot survives a
  content change, password gate + wrong password + correct password, expired link
  403, revoked link 403, revoked portal 403, unknown token 404, access log contains
  GRANTED and every DENIED reason, cross-organization isolation (empty list, 404 on
  read, 404 on issuing a link).
- Full suite: 20 files, 157 tests, all passing.

## Not done here
- No email is sent to the client; the link is shown once in the dashboard for the
  owner to pass on.
- The portal is served by its own Vite dev server in this environment; the
  deployment wiring is Phase 16.
