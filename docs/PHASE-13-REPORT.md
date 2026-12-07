# Phase 13 - AI assistant

## What exists
- packages/ai: two real adapters (OpenAI-compatible chat completions and Gemini
  generateContent), a provider error classifier with distinct outcomes, AES-256-GCM
  storage for keys, redaction, pricing, prompt construction, the assistant itself
  and the database-backed service.
- API: GET /ai/providers, PUT /ai/providers/:provider, POST /ai/providers/:provider/test,
  GET /ai/usage, GET /ai/status, POST /ai/generate.
- Dashboard /ai is a real page: provider settings, a connection test that shows the
  exact outcome, an ask-the-assistant panel that separates facts, inferences,
  suggestions and unknowns, and a usage table.
- Assistant operations: generateText, analyzeProject, explainFailure,
  generateDocumentation, generateClientSummary, generatePresentation,
  suggestImprovements, releaseSummary.

## Rules the code enforces
- Keys are encrypted at rest with a key from AI_ENCRYPTION_KEY and are never
  returned by any endpoint; only "hasKey" is exposed. Error messages are redacted,
  so a provider body that echoes the key cannot leak it.
- The connection test never collapses outcomes: WORKING, INVALID_KEY,
  UNKNOWN_MODEL, RATE_LIMITED, TIMEOUT, NETWORK_FAILURE, PROVIDER_ERROR and
  NOT_CONFIGURED are separate results with their own detail.
- Project content is wrapped in <untrusted_project_data> and the system prompt
  forbids following instructions inside it; instruction-like lines are detected and
  reported to the caller instead of obeyed.
- The model's FACTS section is checked against the supplied evidence; a fact with a
  number or wording the data does not contain is moved to rejectedFacts and never
  shown as a fact.
- Token usage is recorded per call; cost is computed only for models with a
  published price here, and is reported as unavailable otherwise, never estimated.
- AI off is a first-class state: /ai/status says so, /ai/generate answers 404 with a
  clear message, and nothing else in the product changes.

## Tests
- packages/ai: 30 tests (adapters against real provider shapes and status codes for
  both providers, error classification, encryption round trip and tamper rejection,
  redaction, untrusted wrapping, injection detection, section parsing, fact
  verification, pricing).
- apps/api-server/test/ai.test.ts: 13 integration tests (off by default and the
  product still works, key stored and never returned, each outcome reported
  separately, facts filtered, usage recorded, injection flagged, AI turned off
  cleanly, organizations kept apart).
- Full suite: 25 files, 204 tests, all passing.

## What was NOT verified
The live provider round trip. This environment cannot reach api.openai.com or
generativelanguage.googleapis.com, so every adapter test and the demo run use a
stub that returns the providers' real response shapes and status codes (a local
HTTP server answering the OpenAI-compatible shape for the demo). No call to a real
provider was made, and none is claimed.
