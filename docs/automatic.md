# Automatic React tracing with Vite

This is the quickest path for a trusted React project. Register one development plugin. Leave your React components and event handlers unchanged. The [Parcel desk](../examples/unwrapped/App.tsx) example has no SDK imports or calls in its component or service.

## Try the included app

Run npm run demo from CodeLens. At http://127.0.0.1:4710 choose **Projects → Parcel desk → Live trace → Open Automatic**. Click Receive to record a named async action, function, HTTP client and matching Express endpoint. Local calls an imported helper, Repeat uses an inline arrow and Public uses an unlisted endpoint. Fail intentionally throws a TypeError to demonstrate sanitized failure capture. React may display the original error in the sample tab.

## Connect your project

1. In D:\CodeLens run npm ci and npm run build once. Build produces dist/vite.mjs and dist/express.mjs. Leave the dependencies installed here.
2. In your app's Vite config add the plugin **before** the React plugin. Adapt the import to the plugin location. Use a relative path between projects on the same drive, for example ../../CodeLens/dist/vite.mjs, or the local file URL printed by the analyzer. Keep existing plugins and settings. Example for an ESM config on this machine

```js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { codeLens } from 'file:///D:/CodeLens/dist/vite.mjs'

export default defineConfig({
  plugins: [codeLens({ endpoints: ['/api/parcels'] }), react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true }
})
```

Use codeLens() alone to capture handlers without propagating HTTP headers. List only controlled same-origin API paths that never redirect off origin. Keep public development servers and tunnels disabled. Don't commit a machine-specific import into a shared project. The plugin only runs in Vite development with LENS_CONFIG set. The import itself must be resolvable when Vite loads the config.

3. Run the analyzer in CodeLens after saving the config. Use the Vite root directory, matching the exact origin that will be open in your browser. The example assumes the dashboard is already running through npm run demo or npm run dev.

```powershell
Set-Location D:\CodeLens
npm.cmd run analyze -- "D:\Projects\my-app" http://127.0.0.1:5173
```

4. In the target project's own terminal, set LENS_CONFIG to the absolute JSON path from the previous step. Keep both that file and its .plan sidecar in the private CodeLens data directory, outside web roots. Do not use a VITE_ prefix.

```powershell
Set-Location D:\Projects\my-app
$env:LENS_CONFIG = 'D:\CodeLens\.data\REPLACE-WITH-PRINTED-NAME.json'
npm.cmd run dev
```

5. Open the imported snapshot in Studio, select Live trace and click the link to the app. Trigger an action. The Vite terminal reports how many sites were transformed per loaded module. Inspect a step in Studio to see the original source and line range. If the browser uses localhost instead of 127.0.0.1, register that exact origin or use the configured address. Vite must serve from the same root used for analysis.

**After editing**, rerun analysis, update LENS_CONFIG and restart the target. The plugin checks source hashes and pauses ingestion on hot edits of analyzed files to avoid attributing new code to old snapshots. Use Changes to inspect edits and Compare to align recorded actions. Delete the environment variable and restart to disable tracing.

## Optional Express correlation

If your Express routes live under the same analyzed root, use one development middleware registration. No per-route wrappers are needed for unique literal paths recognized by the analyzer. Use the same LENS_CONFIG in your backend terminal. Keep the adapter out of production. Place the middleware before route registration and its error observer after the routes.

```js
import { codeLensExpress } from 'file:///D:/CodeLens/dist/express.mjs'
const lens = codeLensExpress(process.env.LENS_CONFIG)
app.use(lens.middleware)
// Register existing routes here.
app.use(lens.errors)
```

Use a same-origin Vite proxy to your loopback backend as shown in [the example config](../examples/unwrapped/vite.config.mjs). The route adapter skips duplicate, parameterized and wildcard paths. It uses the registered method and path at middleware entry. It cannot establish which downstream handler finished a request. For detailed storage spans or numeric outputs see the [explicit SDK](instrumentation.md).

## Coverage and privacy

- DOM JSX and TSX event attributes support named functions, inline arrows and runtime expressions such as conditional handlers, handler maps and function factories. For a dynamic handler, Studio links to the JSX binding. Calls inside its analyzed function can contribute additional source-linked spans. A disabled binding that evaluates to undefined stays disabled.
- Native Promise then, catch and finally callbacks and unshadowed setTimeout, setInterval, queueMicrotask and requestAnimationFrame calls carry the scheduling interaction into the callback. Studio links to the callback argument. Work may appear after the action has completed. Each interval invocation can add spans to the original trace until recording limits are reached.
- JSX event props such as onClick and onDispatch work on DOM elements and custom components. Function-valued props with other names, such as submit and dispatch, also work on custom components through explicit attributes and enumerable spreads. Studio preserves the original binding through forwarding. A callback assigned to a DOM event can start a trace. A general callback invoked inside an existing trace adds a child span. JSX key and ref are excluded from callback wrapping. Later spreads and explicit attributes keep their usual priority.
- Function-valued render and render-prefixed props such as renderLabel, and function children of custom components, produce render callback traces. Function children can be provided as JSX expressions, a children attribute, or a spread prop. A call inside an existing trace adds a child span. A call outside one starts a render callback trace. Each invocation is recorded, including repeated renders. A trace records callback execution and does not confirm a React commit. Other callback names keep the general callback behavior.
- React imports of useEffect, useLayoutEffect, and useInsertionEffect support direct calls, named aliases, and default or namespace member calls. Studio records each setup and returned cleanup as its own lifecycle trace, linked to the effect registration. React controls dependency checks, unmount cleanup, and any extra invocations in Strict Mode. Lifecycle traces do not claim that a specific click caused the commit.
- Direct global fetch calls with string paths can propagate to allowlisted routes from supported handlers, effects and callbacks. Custom thenables, third-party schedulers and Request objects are outside automatic coverage. Browser-only traces with no backend adapter can show missing correlation.
- The Vite server relays events to the collector using the ingestion token. The browser module receives a project ID and snapshot ID. The plugin generates source maps, leaves files untouched, skips server-side transforms and is inactive during production builds. Use only trusted local applications. No form values, response bodies or raw error messages are recorded.

