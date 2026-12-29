# CodeLens Studio

Explore local JavaScript and TypeScript projects, inspect instrumented React and Express interactions, and compare recorded behavior across source snapshots. No cloud account, AI key or payment required.

## Try in your browser

Open the [CodeLens Studio browser demo](https://mugilan718.github.io/CodeLens-Studio/). It includes recorded Field Supply, Parcel Desk, and Dispatch Board actions. Explore the source, play a trace on the Architecture map, or compare the two Field Supply checkouts and download a retest report. Replaying, comparing, or removing sample recordings applies only to the current browser tab. Reload to restore the original samples.

Under **Projects**, choose a project folder or ZIP. CodeLens reads JavaScript and TypeScript into a browser-only snapshot. In **Live trace**, select **Run preview** to run a trusted React front end that uses React, React DOM, and local JavaScript, TypeScript, CSS, or JSON modules. Interact with the preview and select a recorded step to see its source. The preview uses a sandboxed iframe and does not install project dependencies or run project build scripts. Applications that need other npm dependencies, backend services, or custom Vite plugins can still be inspected as source and run using the local setup below. Imported projects and their recordings are cleared on reload.

To try the full import workflow without your own project, click **Download sample React ZIP** in **Projects**, then import that ZIP and run the preview. Click **Count 0** to record the counter action and its helper call.

To rebuild the browser demo, run `npm run demo:web` with Chrome installed (or set `BROWSER_CHANNEL=msedge`). It records the bundled apps using the local collector, then writes a static site to `output/web-demo`. GitHub Pages publishes the generated site from `gh-pages`.

## Start

Tested with Windows x64, Node 24.18, npm 11 and Chrome. Run these commands in the repository root. On Windows with PowerShell script restrictions use npm.cmd.

```sh
npm ci
npm run demo
```

Open [Studio](http://127.0.0.1:4710). The demo builds Studio and starts two local versions of Field Supply, an automatically traced Parcel desk and a static Counter project. Use Ctrl+C to stop. After installation the build and demo run offline. All assets are local. The lockfile uses the official WebAssembly Rollup distribution for Windows application-control compatibility.

Open **Help** in Studio for a quick-start guide and searchable FAQ. The guide can open the Parcel Desk tracing workflow or take you directly to the setup instructions for your own project.

**Try the comparison.** In Live trace open A and click **Checkout fixed basket**. Open B and repeat. Under Compare choose A · checkout as baseline and B · checkout as candidate, then select Compare sessions. Click the added discount step to inspect the original function. See the [walkthrough](docs/demo.md).

**What should I retest?** Choose two snapshots in Changes and open the later app. Keep Studio on Changes while you repeat an action. The checklist updates as spans arrive, compares the latest recording of that action from each snapshot, and shows changed and matching steps. Missing or partial recordings appear under **Still needs testing**. **Download retest report** saves the current results as Markdown with the project and snapshot labels, action names, and captured outputs. Results cover recorded steps, statuses and captured outputs. Timing remains in the full Compare view. Source links show why an action was suggested, including possible dependency paths up to 12 source-graph edges. Use comparable inputs when repeating the action.

**Try automatic JSX tracing.** Select Projects → Parcel desk → Live trace → Open Automatic. Click Receive. Inspect the action and HTTP 201 rows. The [React component](examples/unwrapped/App.tsx) contains no tracing calls.

## Analyze another project

In Studio, open **Projects → Connect your own project** for the setup steps. Use **Try Parcel Desk** from Projects for a guided path to a sample trace.

For React and Vite, [register the development plugin](docs/automatic.md) before analysis. This works without editing React components.

```sh
npm run build
npm run analyze -- "D:\Projects\my-app" http://127.0.0.1:5173
npm run dev
```

The origin is optional for static analysis. Supply a loopback HTTP origin without a trailing slash to record. Additional arguments after the origin exclude folders or ignore patterns. For example, append fixtures docs. Analyze again after edits and restart the target with the new snapshot configuration. Run the CLI in a second terminal if Studio is already running. Use Projects to select the new snapshot. **dev serves the last Studio build**. Rebuild after dashboard edits.

Analysis reads files without running the project's scripts, installs, build plugins or TypeScript configuration. Only start your own trusted applications. Use the automatic Vite plugin or [explicit SDK](docs/instrumentation.md). Set LENS_CONFIG in the target terminal to the printed JSON path and restart the app. An Open link is the registered address, not a health check.

## Checks

```sh
npm run lint
npm run build
npm test
npm run test:e2e
```

Build includes strict TypeScript checking. The unit and integration suite creates temporary filesystem junctions on Windows. Run from a terminal permitted to create them. The Playwright script uses installed Chrome or set BROWSER_CHANNEL=msedge for installed Edge. Tests use separate .data-test-* directories, capture real interactions and leave screenshots and SQLite files for inspection. These directories are ignored by Git. Browser tests use ports from TEST_PORT through TEST_PORT + 10 (4850–4860 by default).

## Milestones and boundaries

- M0–M1. npm workspaces, TypeScript compiler AST, relative module resolution, files, functions, components, handler and route links, searchable source graph and redacted snapshot inspector. The graph groups symbols by module and pages around the selected file in batches of 30. Callbacks are hidden by default. Dashed paths are guesses from a matching literal route path.
- M2–M3. Automatic Vite tracing with source maps, explicit browser scopes and Express AsyncLocalStorage, per-snapshot recording, persisted timeline, parent links, error classes, measurements, deterministic evidence and source navigation. The UI polls every 1.3 seconds. Recording controls affect ingestion for the selected snapshot. They do not switch off the instrumented application.
- M4. Ancestry and occurrence-aware LCS comparison, saved sessions, source links and allowlisted output differences. The UI compares captured behavior and offers individual source ranges. There is no general source-text diff. Identical matching steps can have different timings.
- M5. Loopback-only deployment, local SQLite, token and origin checks, validation, bounded input, unit/integration and Chrome workflows. See [architecture](docs/architecture.md).
- M6. Changes compares redacted files and symbols across analyzed snapshots. The inspector follows potential reverse dependency paths (up to 500 upstream nodes and 31 hops). Includes Markdown architecture and anonymous trace reports, trace search, configurable retention, keyboard controls and optional local evidence ranking. Git HEAD is checkout metadata only. CodeLens does not check out commits or infer that the working tree is clean. Multilingual explanations remain open.

**Spec follow-up.** Projects includes a guided sample and local connection steps. The browser suite covers keyboard navigation, onboarding, resizable workspace panels and tracing an app that imports via a TypeScript alias. User validation and testing with other screen readers remain open. Optional improvements include direct Git commit comparison and the P2 language, framework and IDE features.

On desktop, drag either divider or use its plus and minus buttons to resize the Source explorer or Source inspector. Focus a divider with Tab and use Left or Right Arrow to move it, or Home and End to reach the width limits. Focus the Architecture graph or source code pane to scroll it with the keyboard. Studio remembers both panel widths in the browser. The panels stack on narrow screens.

Use **Files** next to the snapshot selector to show the Source explorer in any workspace. It starts open on the desktop Architecture map and folded on other views and narrow screens. In **Compare**, use **Show unchanged** to add matching steps to the displayed differences.

The accessibility checks in `npm run test:e2e` run axe-core against all five Studio views in both themes at 320 px and desktop widths. Playwright also checks keyboard focus, graph and source scrolling, resize controls, reduced motion and a recorded failure with a distinct line pattern. These checks cover the bundled workflows in Chrome and use criteria from [WCAG 2.2](https://www.w3.org/TR/WCAG22/).

Windows Narrator in Chrome was used to verify that recorded trace controls read the source file and line range and that selecting a step announces the updated source. The **Skip to source inspector** link moves keyboard focus directly to the inspector.

The analyzer resolves TypeScript and JavaScript path aliases from the project-root tsconfig.json or jsconfig.json, including local extends and project references. Resolution only uses source included in the analysis. Reanalyze after alias configuration changes. Alias settings defined only in a bundler config need a matching TypeScript or JavaScript configuration for Studio to see those links.

Static coverage is intentionally limited. Full dynamic dispatch, CommonJS binding resolution, framework-specific route mounting, generator instrumentation and arbitrary callback propagation are outside its scope. Component classification uses capitalization. Express registration recognizes literal methods on app, router and api. Missing or ambiguous bindings appear as analysis notes. Anonymous names and duplicate suffixes may shift between edits. Counter is a static React fixture. Parcel desk is a separate traced React and Express example.

## Local data and privacy

The default .data directory contains studio.sqlite and private per-snapshot ingestion configuration. Keep it out of shared drives, version control and websites. The database holds project paths, redacted source and traces in plaintext. Redaction handles common credentials and private key patterns but cannot guarantee secrecy. Review your inputs first. Never import sensitive trees or share exports without reviewing them. Anyone with local process or profile access may be able to read this data. Use on a trusted single-user development machine.

Delete snapshots or projects under Projects, sessions under Live trace and comparisons under Compare. Related SQLite records cascade. Deleting a snapshot invalidates its SDK token. The JSON and .plan files remain on disk. The plan contains source paths, hashes and graph metadata. For a full reset stop Studio and remove only its dedicated data directory and disposable test folders. Deletion in Studio never removes application files.

Set environment variables in the shell before launch. LENS_DATA selects a private data directory, LENS_PORT sets the collector port (4710), the two shops use the next two ports and Parcel desk uses the third (4713). LENS_RETENTION sets a global maximum of 2–500 sessions (default 500), enforced on ingestion. Deleting old sessions also deletes affected comparisons. No automatic snapshot expiry. Use the same settings for CLI and Studio.

## Optional local evidence ranking

Set LENS_LOCAL_MODEL to an installed model name and optionally LENS_MODEL_PORT (default 11434). Restart Studio. In the inspector expand Local model and choose Send selected evidence for that symbol. The server calls /v1/chat/completions on 127.0.0.1 only. The provider receives up to twelve relationship records and symbol names including relative paths. No snippet, trace body or API key is sent. Use only a provider you trust to stay local. Model output is limited to selecting and ordering existing evidence IDs. Studio builds cited sentences itself, rejects invalid selections and retains static explanations on failure. Automated tests exercise the protocol using a local test server. No model is bundled.

## Dependencies

Dependencies and exact transitive versions are recorded in package.json and package-lock.json with the installed packages' licensing metadata. React, Vite, magic-string, esbuild, Express, Zod, ignore, Lucide, highlight.js, TypeScript, tsx, Rollup WASM, ESLint, typescript-eslint, Prettier, Playwright, axe-core and type definitions retain their upstream licenses. SQLite is supplied by Node. No externally hosted fonts, assets or analytics.

