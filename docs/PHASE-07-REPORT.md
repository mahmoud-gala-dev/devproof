# Phase 07 - Documentation generator

## What was built

| Piece | File |
| --- | --- |
| Four generators driven by the stored analysis | `packages/documentation/src/generate.ts` |
| Markdown renderer and HTML document | `packages/documentation/src/markdown.ts` |
| PDF export through the local Chrome | `packages/documentation/src/pdf.ts` |
| Documents, versions, hashes, edit guard | `packages/documentation/src/service.ts` |
| API: generate, list, get, edit, versions, export | `apps/api-server/src/routes/v1/documents.ts` |
| Documentation view with editor and exports | `apps/dashboard/src/pages/Documentation.tsx` |

## Real run

```
== generate
TECHNICAL CREATED v1, FUNCTIONAL CREATED v1, DEVELOPER CREATED v1, CLIENT CREATED v1
== list
CLIENT v1 1298 bytes edited=False dbae322077
DEVELOPER v1 1579 bytes edited=False b6194c5d56
FUNCTIONAL v1 1392 bytes edited=False 4401877905
TECHNICAL v1 6108 bytes edited=False 0010053140
== export html  -> html=200 bytes=2513
== export pdf   -> pdf=200 bytes=27834 ; file: PDF document, version 1.4, 2 pages
== manual edit  -> v2 edited=True
== regenerate without force
TECHNICAL UNCHANGED / FUNCTIONAL UNCHANGED / DEVELOPER UNCHANGED
CLIENT CONFLICT "This document was edited by hand. Regenerating would replace those edits; confirm to overwrite."
== regenerate with force -> CLIENT UPDATED v3
== versions
v3 False 1298 bytes dbae322077
v2 True   69 bytes 97e594228a
v1 False 1298 bytes dbae322077
```

## Rules this phase keeps

- Every sentence comes from the stored analysis (technologies, dependencies,
  routes, pages, scripts, findings, limits) or is labelled as template text in
  `templateSections`.
- User roles, state management and workflows are reported as not determined by
  static analysis rather than invented.
- A hand-edited document is never overwritten without `force`.
