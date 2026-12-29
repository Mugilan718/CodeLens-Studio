# Architecture

The CLI canonicalizes the root and reads supported JS, JSX, TS and TSX files. It skips hidden entries, symlinks, dependency and output directories, common key files, binary data and positive root .gitignore patterns. The scan allows 2,000 files, 1 MB each, 12 MB total, 15,000 entries and 15,000 nodes plus edges. A cooperative 20-second check runs during traversal. A single compiler operation can exceed it. Use trusted local trees only.

A TypeScript compiler host resolves relative imports against the in-memory file map. Symbol identity combines relative path with lexical names. Ranges are one-based lines and zero-based columns. The source fingerprint is computed before redaction. Each project UUID and fingerprint prefix identify a stored graph, including redacted files and coverage notes. Source is read by snapshot key only. Reimporting unchanged code refreshes its origin and label.

The SDK creates an action ID and an independent trace ID. Each child names its parent. Instrumented same-origin HTTP calls carry x-lens with trace UUID, client span UUID and snapshot key separated by dots. The middleware uses the matching snapshot and request-local storage. Scope is explicit on the client. Measurements use monotonic clocks and wall time only for ordering. The SDK sends completed events in bounded, best-effort batches. It does not harvest input, headers, bodies or error messages.

SQLite schema version 1 stores projects, snapshots, traces, spans and comparisons. Strict schemas, symbol membership, token scope, transactions, unique IDs and foreign keys constrain writes. Limits are 64 KiB per request, 64 spans per batch and 256 per trace. A late span invalidates saved comparisons involving its trace. Reload and compare again. The collector is a single-process local development service.

Studio requests GET /session with X-Studio set to local and uses a process-specific bearer key for /api. Host, origin and same-origin browser protections limit access. The bootstrap is accessible to native programs on this computer. Only POST /ingest supports CORS, for configured loopback origins and a separate snapshot-scoped bearer key. Do not proxy this service to a network.

| Operation | Endpoint |
|---|---|
| List snapshots, sessions and saved pair IDs | GET /api/state |
| Read source and graph | GET /api/graph/:id |
| Set ingestion | POST /api/record/:id with enabled |
| Compute or retrieve a pair | POST /api/compare with a and b, GET /api/compare/:id |
| Purge selected data | DELETE /api/projects/:id, /api/snapshots/:id, /api/traces/:id or /api/comparisons/:id |

The engine visits parents before children, flags missing roots, orphans and missing server links, and aligns ordered rows by kind, source identity, ancestry and occurrence. Comparison considers status, error class, HTTP code, count and total. Reordering can appear as removal and addition. Unobserved events cannot establish that code did not run.

