# CodeLens Studio

CodeLens is a local JavaScript and TypeScript source explorer and trace debugger. Use `CodeLens_Codex_Build_Spec.md` for milestone scope and `README.md` for setup and current limits.

## Develop and verify

- Install with `npm ci` and run `npm run demo` from the root. The supported development setup was verified with Node 24, npm 11, and Chrome. In PowerShell, use `npm.cmd` if script execution is restricted.
- Run `npm run lint`, `npm test`, and `npm run test:e2e`. The browser suite builds Studio and exercises Field Supply, Parcel Desk, and Dispatch Board. It defaults to installed Chrome. Set `BROWSER_CHANNEL=msedge` to use installed Edge. Unit and integration tests need permission to create temporary junctions on Windows.
- Keep fixture apps on loopback. Use separate temporary data directories and available test ports when running test invocations concurrently.

## Project conventions

- Keep static analysis read-only. When analyzing a project, read source and configuration without running its code, scripts, or build plugins.
- Preserve source locations and application behavior when changing automatic instrumentation. Exercise changes against a fixture through the normal trace collector and Studio workflow.
- Keep tests grounded in recorded actions and source ranges. When changing Studio interactions, check keyboard focus, accessible names, and light and dark themes.
- Keep `.data`, `.data-test-*`, environment files, captured traces, and user project data out of version control and release archives. Use the bundled fixtures for shareable examples.
