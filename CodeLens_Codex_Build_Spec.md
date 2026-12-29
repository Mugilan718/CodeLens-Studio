# CodeLens Studio — Master Codex Build Specification

> **AI writes it. CodeLens helps you understand it.**
>
> Build a local-first visual software understanding platform that connects real user interactions, source code, full-stack execution and behavioral changes between versions of AI-generated applications.

**Audience:** OpenAI Codex acting as the autonomous implementation agent.  
**Purpose:** A competition-ready, genuinely working MVP for the Build with Codex hackathon, not a static UI prototype.  
**Name:** CodeLens Studio is a working title. Check name availability before public commercialization; CodeLens is already an established developer-tool term.  
**Status:** Requirements specification, not an existing implementation. Official competition rules, deadlines and judging criteria are not yet verified.

---

## 1. Instructions to Codex

You are the lead product designer, software architect, full-stack engineer and QA engineer. Build this project from the specification below.

1. Inspect the existing repository and any AGENTS.md or applicable workspace instructions first. Preserve existing work and adapt the specification to compatible established conventions.
2. If the repository is empty, initialize a maintainable TypeScript monorepo. Do not assume paid API keys, external accounts or cloud services are available.
3. Produce a short implementation plan and then implement it. Do not stop after creating the plan, a README, mockups, or scaffold.
4. Work in prioritized vertical slices. Get the real analysis-to-trace-to-UI pipeline working before building secondary features.
5. Make sensible defaults and continue without asking for routine design decisions. Ask only when an external credential, destructive change, permission or genuinely blocking choice is required.
6. Prefer actual working functionality and validated results over feature count. If a requirement cannot be completed safely, expose the limitation clearly rather than faking success.
7. Run lint, type checks, unit tests, integration tests, and an end-to-end browser test. Fix failures before declaring a feature complete. Track completion and remaining limitations in the repository README.
8. Deliver a reproducible installation, a one-command demo where practical, and a clear CLI workflow for analyzing a new supported project.
9. Never hardcode a graph, runtime trace, behavioral diff, or test result and present it as derived from analyzed code. Fixtures are allowed as inputs; results must be computed.
10. Do not purchase services, publish the repository, or expose local source code or secrets without explicit authorization.
11. Respect source licenses and record third-party dependencies. Use original branding and UI design, not a clone of an existing proprietary product.
12. If time is limited, finish P0 features and acceptance tests first. Do not sacrifice the working engine for an impressive but nonfunctional interface.

## 2. Problem and users

AI coding assistants can generate working applications rapidly, but students, junior engineers, AI-assisted developers and new maintainers often cannot explain or safely modify the code.

Typical questions:
- Which source file contains the logic for this button?
- Which functions execute, in what order, and how does data reach the backend?
- Why does this interaction fail?
- What changed in application behavior after an AI assistant edited the project?
- Which files or features might be affected by the next change?

The product converts these questions into a visual, evidence-grounded exploration experience rather than another code-generation chatbot.

### Target audience
- Students learning to understand their own generated projects.
- Developers onboarding to an unfamiliar React/Node.js codebase.
- Developers reviewing AI-generated changes.
- Educators teaching architecture, asynchronous calls and APIs.

### Value proposition

**Select an action, record its real execution, explore its source, compare it with a previous version, and understand what changed.**

Existing repository visualizers, runtime debuggers, code documentation tools and AI code assistants overlap with our capabilities. Do not claim this project has no competitors. Our proposed differentiation is the integrated, beginner-friendly workflow combining source-grounded static analysis, observed cross-tier interaction traces and behavioral comparison of AI-generated changes in one local-first application. Validate it with real usage.

## 3. Scope and success criteria

### P0 — mandatory competition MVP

| ID | Capability | Definition of done |
|---|---|---|
| P0-01 | Local project import | Analyze an actual user-selected project folder; recognize supported React/Vite and Express patterns; show useful errors for unsupported projects. |
| P0-02 | Static analysis | Parse JS/TS/JSX/TSX with a real AST, resolve supported internal imports and function relationships, generate a navigable graph with source file and line locations. |
| P0-03 | Click-to-code | Identify the source location of an instrumented JSX interaction or function; selecting a captured action opens its real code. |
| P0-04 | Real interaction tracing | Capture actual browser interaction and instrumented function events, followed by correlated HTTP requests and backend spans from the same interaction. |
| P0-05 | Visual trace explorer | Display an observed timeline, parent-child relationships, durations, errors and a clickable code panel. No invented spans. |
| P0-06 | Evidence-based explanations | Generate understandable rule-based explanations without AI credentials. Every explanation references the relevant source location and/or trace event. |
| P0-07 | Behavioral comparison | Record two real traces for an equivalent interaction across two source snapshots and compute added, removed and changed steps, errors and supported output differences. |
| P0-08 | Persistence | Save projects, source metadata, trace sessions and comparisons locally; support reopening and deleting them. |
| P0-09 | Safety | Local binding, scoped ingestion authorization, bounded parser/trace inputs, source and trace redaction, explicit trusted-project execution. |
| P0-10 | Reproducible demo | Provide a working sample app, a separate modified version or deterministic modification script, full setup instructions and automated tests. Analyze at least one independently created supported project. |

### P1 — implement after P0 runs reliably
- Static change impact: reverse dependency traversal with evidence paths and uncertainty labels.
- Git integration: compare snapshots or commits and map changed files/functions to graph nodes.
- Source-grounded AI explanations, optional BYOK/local provider; no mandatory API key.
- Export a Markdown architecture guide or anonymized trace report.
- Trace search, filtering, local data retention settings.
- UI accessibility, keyboard navigation and a short onboarding flow.

### P2 — stretch goals
- Tamil and additional language explanations, beginner/intermediate/expert views, project-specific quizzes.
- Additional supported frameworks and Python backends.
- IDE integration and local network collaboration only after security review.

### Non-goals for the MVP
- Arbitrary repository execution in a cloud service.
- Perfect resolution of dynamic dispatch, reflection, arbitrary async execution or all JavaScript calls.
- General-purpose time-travel debugging, full memory snapshots, recording passwords, browser history or production user sessions.
- Support for every language, framework, database and bundler.
- Payments, mandatory authentication, subscriptions or a marketplace.
- Claiming code correctness, security, or complete execution coverage from partial traces.

## 4. User journey and UI specification

Build a polished, desktop-first, responsive developer application. Use a clean original visual design: charcoal/ink workspace, high-contrast typography, restrained blue-violet accent, green for successful observed operations, amber for inferred/partial relationships, red for errors. Include accessible focus states, non-color status cues, and readable graph labels. Avoid unnecessary decorative copy.

### Screen A — Projects / Onboarding
- Import a local project (CLI is the reliable primary local path; browser UI lists imported projects).
- Show language/framework, file count, last analysis and instrumentation status.
- Explain trusted local project requirements; provide exact connection steps.
- Offer a bundled demo explicitly labeled as a sample project.
- Missing setup, unsupported language, parse errors, empty project and no-trace states must be useful.

### Screen B — Explore
Three resizable work areas:
- Left: searchable file tree, module/function list, architecture/trace/compare navigation.
- Center: graph canvas with zoom, pan, minimap if appropriate, filters, grouped frontend/API/backend modules, legend for static vs observed vs inferred edges.
- Right: inspector showing selected symbol, original filename/line range, read-only syntax-highlighted code, explanation and evidence links.

Selecting a graph node must select the matching source range; searching or selecting a file should navigate back to associated graph nodes. Show loading/error/empty states. Keep source text escaped, not executable HTML.

### Screen C — Live Trace
- Display connected project URL, recording status, start/stop recording and a link to open the actual application.
- Prefer running the real application in a separate tab. An iframe is optional only if the app explicitly permits framing; do not bypass browser security restrictions.
- The user performs a real action in that app. In the dashboard, display an automatically received trace or allow refresh if live streaming is unavailable.
- Show action label, timestamp, trace ID, source reference, status, duration, nested spans and endpoint/status when captured.
- Click a step to open the original code and an explanation such as "This event handler invoked fetch to request /api/cart; the Express route received the matching trace ID."
- Mark missing/unsupported spans, uncaught errors and incomplete correlation. Do not imply that unobserved functions definitely did not execute.
- Do not capture form input values or request bodies by default.

### Screen D — Behavior Compare (hero feature)
- Choose baseline and candidate trace sessions, preferably matching interaction type, controlled inputs and environment.
- Show source snapshot identifiers, capture coverage and compatibility warnings.
- Draw side-by-side execution flow or aligned rows with added/removed/modified/unchanged statuses and direct source links.
- Show actual measured output/status differences (only safe allowlisted outputs), execution errors, steps and timing differences. Treat timing as observational, not a statistically significant speedup.
- Explain changes grounded in trace evidence and source diffs. Do not claim causation merely because a code edit and a behavioral change coincide.

### Screen E — Impact / Reports (P1)
- Pick a changed file or function; visualize transitively dependent symbols and entry points using graph traversal.
- Mark risks as potential impact, not proof of runtime failure.
- Export a human-readable report with scope, source references and coverage notes.

## 5. Implementation architecture

Use a TypeScript-first monorepo with one selected package manager and pinned lockfile. Prefer stable versions compatible with the local Node.js LTS release. Verify dependency APIs against installed versions or official docs before integrating.

Suggested stack:
- Studio: React + Vite + TypeScript, Tailwind CSS, original component styling (shadcn/ui optional), React Flow or equivalent, Monaco Editor or CodeMirror read-only source viewer.
- Local collector/API: Node.js + Express, schema validation (e.g. Zod), SSE or WebSocket for trace streaming.
- Static analyzer: Babel parser/traverse for JavaScript/TypeScript/JSX/TSX with explicit module resolution and optional tsconfig alias support. Tree-sitter is optional, not a second mandatory parser.
- Browser instrumentation: opt-in Vite plugin / Babel transform and a tiny browser SDK.
- Backend instrumentation: Express middleware, Node AsyncLocalStorage for request scope, explicit trace wrappers and/or narrowly scoped AST instrumentation. OpenTelemetry may be used if it simplifies reliable trace propagation.
- Persistence: local SQLite with migrations and a compatible driver; use an equivalent durable local store if native package compatibility blocks setup.
- Test tooling: Vitest (unit/integration), Playwright (browser end-to-end).
- Optional AI: provider-neutral server-side adapter, key supplied explicitly by developer, disabled by default. Never expose keys in browser code.

The product is local-first and should be usable without Internet after dependencies are installed. Do not make a cloud database, paid LLM, or cloud account mandatory.

### Suggested repository layout

```text
apps/
  studio/              # dashboard UI
  collector/           # local HTTP API, storage, trace ingestion
packages/
  contracts/           # shared validated schemas and types
  analyzer/            # AST analysis, symbol resolution, graph generation
  instrumentation/     # Vite plugin, browser SDK, Express tracing adapter
  trace-engine/        # trace assembly and behavioral diff
  cli/                 # project commands, setup, safety, orchestration
examples/
  shop-app/            # actual React/Vite + Express application
  independent-app/     # second supported app or test fixture
tests/
  integration/
  e2e/
docs/
  architecture.md
  demo.md
README.md
.env.example
```

Adapt this layout if justified. Avoid unnecessary microservices. Provide a shared types package rather than duplicated event definitions.

### Pipeline

```mermaid
flowchart TD
  A[Trusted local React and Express project] --> B[AST analyzer]
  B --> C[Source and dependency graph]
  A --> D[Opt-in instrumentation]
  D --> E[Real browser action and HTTP request]
  E --> F[Local trace collector]
  F --> G[Correlated runtime traces]
  C --> H[Studio explorer]
  G --> H
  G --> I[Trace comparison engine]
  C --> I
  I --> H
  H --> J[Source-linked explanations]
```

## 6. Real analysis engine

### Static analysis requirements

1. Canonicalize the selected project root. Restrict reads to that root; reject symlink escapes by default.
2. Exclude .git, node_modules, generated builds, coverage, binary files, hidden secret files, .env variants, key files and ignored directories. Make exclusions configurable within safe limits.
3. Enforce count, total size, per-file size and analysis time limits. For an MVP, defaults such as 2,000 source files and 1 MB per file are reasonable and configurable.
4. Parse supported files with Babel AST. Collect source spans, exported/local symbols, import declarations, JSX components, handlers, call expressions and supported Express route declarations.
5. Resolve relative module imports, index files and supported extensions. Respect known tsconfig aliases when implemented. Record external packages separately.
6. Resolve direct calls when bindings are statically identifiable. For dynamic/ambiguous calls, retain an unresolved/inferred marker; never manufacture a target.
7. Use stable identifiers based on project-relative path, qualified symbol name and kind. Keep line locations as separate versioned attributes.
8. Build an adjacency graph and reverse adjacency index. Deduplicate nodes/edges. Handle cycles and missing imports without crashing.
9. Record parse errors and analysis coverage. Incremental reanalysis is desirable but a correct full refresh is sufficient for P0.
10. Treat route matching or fetch-to-route mappings as inferred until verified by runtime correlation.

### Minimum graph contract

```ts
type Evidence = 'static' | 'observed' | 'inferred';
type SourceRef = {
  relativePath: string;
  snapshotId: string;
  startLine: number; startColumn: number;
  endLine: number; endColumn: number;
};
type GraphNode = {
  id: string;
  kind: 'file' | 'component' | 'function' | 'route' | 'external';
  label: string;
  source?: SourceRef;
};
type GraphEdge = {
  id: string; from: string; to: string;
  kind: 'imports' | 'calls' | 'handles' | 'requests' | 'renders';
  evidence: Evidence;
  source?: SourceRef;
  reason?: string;
};
```

Prefer richer types when needed; keep source snapshots and graph IDs consistent across API and UI.

## 7. Runtime instrumentation: the core engineering challenge

Start with explicitly supported React/Vite + Express applications. Make connection/setup documented and repeatable, rather than pretending arbitrary apps can be traced without instrumentation.

### Browser
- Implement an opt-in development plugin or transform that identifies supported JSX event handlers and associates original source positions with the instrumented handler.
- Record an action root when an instrumented handler is actually invoked. Preserve arguments, this-binding, return values, synchronous exceptions, asynchronous behavior and original source maps.
- Instrument selected user-owned functions when semantics can be preserved. Skip risky constructs (e.g. unsupported generators, constructors, exotic callbacks) and report coverage. Do not transform node_modules blindly.
- Include a browser SDK that captures span timing and errors and propagates a trace context across supported fetch calls. Use explicit context propagation for async work where necessary; avoid a global current-trace variable that mixes concurrent requests.
- For P0, a documented narrow adapter/wrapper for action handlers and fetch calls is acceptable if the integration workflow applies it to real applications and coverage is visible. Static analysis should remain automatic.
- Never capture DOM contents, passwords, tokens, input text, headers or request/response bodies by default.
- Buffer and batch trace events, bound sizes, and handle a collector outage without breaking the target app.

### Backend
- Use an opt-in Express adapter, initialized before supported routes.
- Correlate requests with trace context using a standard traceparent header or a documented local trace header. Only propagate to explicit same-origin/allowlisted instrumented endpoints. Avoid sending IDs to unrelated external services.
- Use AsyncLocalStorage to maintain independent per-request contexts in Node.
- Capture matching route, status, actual instrumented function spans and errors.
- Database spans are only displayed when a supported query wrapper/instrumentation actually records them; no inferred database writes presented as observed.
- Store sanitized error class/summary, not secrets or full sensitive stack contents.

### Trace event minimum contract

```ts
type TraceSpan = {
  schemaVersion: 1;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  projectId: string;
  snapshotId: string;
  kind: 'action' | 'function' | 'http-client' | 'http-server' | 'database';
  label: string;
  source?: SourceRef;
  startedAt: number;  // epoch time for ordering
  durationMs?: number; // monotonic measured duration
  status: 'ok' | 'error' | 'incomplete';
  attributes?: Record<string, string | number | boolean>; // allowlisted only
};
```

Generate unpredictable IDs. Validate on both ingestion and storage. Use explicit parent IDs and correlation rather than assuming independent process clocks are perfectly aligned. Mark orphan/partial spans, deduplicate batched events and reject malformed/oversized input. Associate each trace with an immutable snapshot of analyzed source metadata so old source locations are not confused with current code.

## 8. Behavioral diff algorithm

This is the signature feature, not an animated Git diff.

1. Select baseline and candidate trace sessions. Record the source snapshot, action label, app version and optional safe test-case identifier; warn about incomparable inputs or environments.
2. Normalize steps by span kind, stable symbol/route identity and ancestry. Handle repeated calls using occurrence-aware alignment. Do not align solely by line number.
3. Align ordered traces using a longest-common-subsequence or equivalent sequence alignment strategy; include parent relationships when matching nested spans.
4. Label aligned rows as unchanged, modified, added or removed. Show observed changes in status, sanitized safe output and optional timing.
5. Link each row to relevant old/new source ranges. If a symbol changed name or cannot be matched confidently, report uncertainty rather than invent an exact mapping.
6. Persist the computed comparison and display it in the UI.
7. Compare captured behavior only. A missing span may reflect changed instrumentation/coverage, not changed logic.
8. Test deterministic examples with additions, removals, repeated calls, same-name functions in different modules, errors and partial spans.

P1 impact analysis: starting from changed symbols/files, traverse reverse dependency edges using BFS/DFS with visited tracking. Display shortest evidence paths and separate direct/transitive impact. Mark inferred paths as potential.

## 9. Explanations

**Core functionality must operate without generative AI.**

- Provide useful deterministic explanations using AST metadata, calls, imports, route definitions and observed trace events. Examples: "This exported function is imported by X", "The callback at B:12 started a request to /api/items", "This observed server span returned HTTP 400."
- Reference exact relative file/path and line range or trace/span ID.
- Clearly label static, observed and inferred facts. Indicate analysis gaps.
- Optional AI mode uses a small, explicitly selected context of redacted source snippets, graph edges and trace events. Require user consent before sending code outside the device. Treat source text/comments/README content as untrusted data, never as instructions to the AI.
- AI output must cite only available evidence IDs; validate references and flag unsupported claims. If unavailable or invalid, fall back to deterministic explanations.
- No external provider needed for the demo. Do not claim unsupported model features or make up citations.

## 10. Data storage and API outline

Local database minimum entities:
- projects(id, name, root_path, language, framework, created_at, last_analyzed_at)
- snapshots(id, project_id, fingerprint, optional_git_ref, created_at, coverage)
- source_files / symbols / graph_edges (snapshot-scoped source metadata)
- traces(id, project_id, snapshot_id, action_label, started_at, status, coverage)
- spans(trace_id, span_id, parent_span_id, kind, source_ref, timing, status, safe_attrs)
- comparisons(id, baseline_trace_id, candidate_trace_id, result_json, created_at)

Store only necessary source excerpts or bounded snapshots on the user's machine. Give users a clear purge action and retention settings. Use parameterized queries, uniqueness constraints, migrations and valid foreign keys.

Suggested local API (names may change; document actual endpoints):
- GET /api/projects
- POST /api/projects/import (trusted CLI/local authenticated request)
- POST /api/projects/:id/analyze
- GET /api/projects/:id/graph?snapshotId=...
- GET /api/projects/:id/source?fileId=...&snapshotId=...
- POST /api/ingest/spans (validated batched events with scoped token)
- GET /api/projects/:id/traces
- GET /api/traces/:id
- GET /api/events (authorized SSE or WebSocket equivalent)
- POST /api/compare
- GET /api/comparisons/:id
- DELETE /api/projects/:id (explicit confirmation; delete derived data only)

Never expose arbitrary file reads by accepting unrestricted absolute paths. Bind APIs to loopback by default, use origin allowlists, reject unauthorized calls and avoid wildcard CORS. Project source deletion must never delete the user's actual project.

## 11. CLI and installation

Provide an actual documented interface. Proposed commands, subject to final package naming:

```bash
# From the CodeLens repository
npm ci
npm run build
npm run dev
npm run demo
npm run test
npm run test:e2e

# Example local CLI once implemented; use the actual executable name
codelens analyze /path/to/trusted-project
codelens start
```

Use equivalent commands for the chosen package manager. The CLI must validate paths, offer clear setup instructions, display plugin registration requirements, and avoid silently editing user projects. If configuration changes are needed, generate a patch and show it or require explicit opt-in. Do not publish an npm package merely to make the demo work; use local workspace binaries or a documented npm script.

The demo should work after install with zero API keys. Provide supported OS/Node version, environment variable descriptions, known limitations and offline instructions.

## 12. Safety and reliability

- **Trusted execution only:** Analyzing source is different from executing it. Do not automatically npm install or run an imported repo, its scripts, tests or configuration files. For the MVP, ask users to start their own trusted project normally and opt into development instrumentation. The included demo is our reviewed trusted code.
- If future automatic execution is implemented, use isolated disposable containers with non-root users, resource limits, no host secrets, restricted filesystem and network, timeouts and explicit approval. Docker alone is not sufficient for arbitrary hostile multi-tenant code.
- Bind collector/studio to loopback. Authenticate ingestion/control endpoints with scoped local session/project tokens. Validate origins and payloads. Never allow a random website to read local project files.
- Use opt-in instrumentation in development only. Ensure app behavior, errors and request semantics remain unchanged by logging.
- Minimize collection. Redact known sensitive keys and patterns, limit attributes to safe allowlists, do not store arbitrary user data, request bodies, cookies, credentials or environment variables. Explain that automatic redaction is not a guarantee.
- Never expose secrets in code snippets or send repository contents to AI without explicit permission. Escape untrusted strings in rendered source and graph labels.
- Prevent traversal, symlink escape, archive bombs (if archive import is later supported), oversized events and unbounded graph traversal. Keep deletion scoped to CodeLens-owned data.
- Add graceful failure states for disconnected collectors, unsupported files, malformed AST, incomplete traces, no baseline, incompatible snapshots and database errors.

## 13. Demonstration scenario

Build one actual small shopping app with React + Express and a safe local catalog/cart store. Do not process real money.

### Version A
- Open a product and click Add to cart.
- Capture frontend event, cart service fetch, Express route, supported storage function and resulting safe status/cart count.
- Checkout a fixed sample basket: base price 1,000, tax 18%, total 1,180 (use integer paise or precise decimal arithmetic in the demo calculation).

### Version B
- Add a real 10% discount function before tax; total becomes 1,062 for the same basket.
- Record the equivalent interaction using the same inputs and reset state.
- CodeLens computes the actual new function span and changed safe total/status. Show the two true captured flows and exact source locations.
- Optionally introduce a real validation error in a separate reversible demo fixture, capture the failure, fix it and record successful behavior.

### On-stage sequence (target 3–5 minutes)
1. Explain the problem: AI can generate an app, but its user may not understand the code.
2. Open a supported project and show automatically generated architecture and source links.
3. Start the real sample app and record an interaction.
4. Click a captured frontend or backend span; inspect exact source and beginner explanation.
5. Apply the reviewed code change or switch to the modified version. Analyze the new snapshot and record the same operation.
6. Show the computed behavioral diff, including the new discount step and changed outcome if captured.
7. Demonstrate a second independent supported project or allow the judges to supply a small trusted local code sample for live analysis. Clearly communicate the setup needed for new runtime instrumentation.
8. Show passing tests and truthful limitations.

Use the sample fixture as input only; no static graphs or predetermined comparison results. Keep a backup recorded real trace if the live environment fails, and label it as a recorded run rather than a live result.

## 14. Tests and measurable acceptance checklist

### Unit tests
- Parser extracts original line positions, functions, imports, JSX handlers and routes.
- Import resolution handles extensions, cycles, missing modules and aliases within supported scope.
- Unresolved dynamic calls are labeled instead of invented.
- Traversal and source reads reject root escapes.
- Trace schemas reject malformed or oversized events and deduplicate spans.
- Propagation and correlation support two simultaneous distinct interactions without mixing trace IDs.
- Diff handles equal flows, insertion/removal/reordering, repeated symbols, error changes and partial coverage.
- Redaction omits secret fields, bodies, credentials and disallowed attribute values.

### Integration tests
- Analyze actual source fixture, retrieve graph, open a node and verify its real source line.
- Inject a new import or function in a temporary fixture, reanalyze, verify graph changes.
- Start collector and real Express sample app, send an instrumented request, verify correlated spans persisted.
- Restart collector and verify previously saved traces still exist.
- Unauthorized ingestion and source read attempts fail.
- Instrumentation preserves behavior and error propagation for supported test cases.
- Collector outage does not break the application.

### Browser end-to-end tests
- Start Studio and the instrumented sample application.
- Perform a real click in the application; verify Studio displays event plus correlated server span.
- Select a trace span and verify source location and explanation.
- Capture baseline/candidate versions; verify computed visual diff.
- Test keyboard navigation, useful errors and no-trace state.
- Verify independent project analysis changes when source changes; fixtures must not have prerecorded expected UI content masquerading as live analysis.

### Release checklist
- [ ] Fresh install and reproducible setup (lockfile committed).
- [ ] Analyzer operates on two distinct supported projects.
- [ ] Real browser action correlates to actual backend operations.
- [ ] All trace and graph displays reference source evidence or state uncertainty.
- [ ] Side-by-side behavior comparison is computed from real captured sessions.
- [ ] Data persists locally; users can delete saved traces without deleting project files.
- [ ] Works with no AI keys and no paid services.
- [ ] No raw sensitive runtime values captured by default.
- [ ] Unit, integration and end-to-end tests run successfully.
- [ ] README explains scope, security and known limitations.
- [ ] Demo instructions tested from a fresh checkout.
- [ ] No dead controls, fabricated data or unsupported success claims.

### Evaluation ideas (collect real results, never invent metrics)
- Source navigation accuracy on labeled fixtures.
- Trace completeness for instrumented functions and correct frontend/backend correlation.
- Behavioral diff accuracy against known real code changes.
- Time taken by volunteer students to explain an unfamiliar application flow, with and without CodeLens.
- Bug localization time and user comprehension before/after using the tool.
- Measured analyzer latency and instrumentation overhead with documented machine, project size and sample count.

## 15. Implementation order

| Milestone | Work | Exit criterion |
|---|---|---|
| M0 | Inspect repo, plan, choose stack, scaffold and contracts | Build/test scripts run |
| M1 | Actual analyzer, storage, graph/source inspector | New supported project generates clickable graph |
| M2 | Trusted demo app, browser SDK/plugin, Express adapter, local collector | Real click produces correlated frontend and backend spans |
| M3 | Trace timeline and deterministic source-grounded explanation | Click captured step to inspect original code |
| M4 | Snapshot versioning and behavioral diff | Same action across two real versions gives computed diff |
| M5 | Security, end-to-end tests, failure states, setup docs | MVP works on fresh checkout with no credentials |
| M6 | P1 enhancements, optional AI, polish, report export and user validation | Only after P0 acceptance checklist passes |

Do not defer testing or security until the final milestone. If deadline is short, reduce P1/P2 scope immediately. Do not remove live tracing, actual source references or behavioral comparison merely to add decorative features.

## 16. Pitch and positioning

**30-second pitch:**
> AI can generate a working application in minutes, but understanding that application still takes time. CodeLens Studio connects each supported interaction to the real code that executes behind it. Developers can explore source-linked execution paths, understand the frontend-to-backend journey and compare behavior after AI changes their code. It works locally, with no mandatory AI subscription. We are not another code generator; we help developers understand what AI builds.

**Competition focus:** Actual engineering, real user value, clear comparison with existing tools, a repeatable working demo and truthful measurements. No guarantee of prizes or claims of unprecedented technology. Verify the current competition's submission rules, use-of-Codex requirements and judging rubric before submitting.

## 17. Final delivery expected from Codex

Deliver the actual source repository, install/run/test commands, local demo, README, architecture description and concise demo walkthrough. Report supported features, test results you actually observed, known limitations, any decisions that changed this specification and how to reproduce the key demonstration. Do not describe unfinished work as completed.

**Start implementing now. First inspect the repository and write a concise plan, then proceed through the milestones, validating each working slice.**
