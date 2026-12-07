# Decisions needed before the phases start

Each item is a real fork in the road, not a preference. The default written here is what happens
if nobody answers.

**D-1 — Scope and order.** All eight phases, in the order given, or a first slice?
*Default:* phases 1 → 2 → 7 first, because a tour that cannot be validated is a demo, and
delivery without a player is useless. Editor, AI, narration and recorded demos after.

**D-2 — Which text-to-speech provider, and whose key.** The repository has no speech adapter and
no key. Options: OpenAI (`/audio/speech`, same key as the chat provider already stored, good
Arabic voices), Gemini speech models, or a dedicated vendor (ElevenLabs — best Arabic quality,
separate account and billing).
*Default:* OpenAI behind the existing provider config, because the key and the encryption path
already exist; the interface stays provider-agnostic so another vendor can be added later.
*Needs:* a key with speech access, and a monthly cap the user is comfortable with.

**D-3 — Scanning runs on the paired local agent, not on the server.** This is forced by the
architecture (see C-1). It means a tour cannot be scanned or validated while the developer's
machine is offline.
*Default:* accept it, and make the UI say "no agent is online" instead of pretending.
*Alternative:* add a headless browser to the server deployment — a bigger change with its own
security surface.

**D-4 — Every tour needs a project version.** Projects in this product do not always have one.
*Default:* refuse to create a tour without a version and offer to create `v1` in the same click.
*Alternative:* allow tours on a project with no version and backfill later — weaker, because the
"which build is this tour for" question then has no answer.

**D-5 — Action steps against a production URL.** A validation run performs the interactions a
step declares. On a live production app that could create real data.
*Default:* action steps are only validated against a sandbox URL or a localhost source; on a
production URL the run is `BLOCKED` with that reason.
*Alternative:* allow it with an explicit per-project override that the user turns on.

**D-6 — Portal visit logging.** `portal_visits` already stores IP and user-agent for every portal
open. Tour analytics will not. Aligning the two is a separate decision with its own migration.
*Default:* leave `portal_visits` as it is, and keep tour analytics clean.

**D-7 — Live mode needs the customer's developers to embed the SDK.** DevProof cannot inject
itself into someone else's origin, and the spec forbids bypassing that.
*Default:* ship the SDK with a copy-paste snippet and a verification endpoint that tells the
user whether the embed works. Until a project embeds it, that project can use sandbox and
recorded modes only.

**D-8 — Publishing is an approval, always.** `PUBLISH_TOUR` is `MANDATORY` / `HIGH` in the
approval policy, so it goes through the existing Approvals screen with a content hash.
*Default:* as described; no auto-publish path exists, not even for an owner.

**D-9 — Analytics retention.** Sessions and events grow forever otherwise.
*Default:* keep raw events 90 days, keep the aggregates (per version, per step) indefinitely; a
cleanup job is added in phase 8 and its existence is stated in the UI.

**D-10 — Where recorded demos are served.** The replay page must be same-origin with the player.
*Default:* served by the API on its own path (`/replay/:artifactId`), token-gated like the portal,
rather than on the portal's origin, so a portal password cannot be bypassed through a replay
link.
