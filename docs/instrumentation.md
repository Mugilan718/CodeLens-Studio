# Explicit React and Express SDK

For automatic event tracing, start with the [Vite plugin](automatic.md). The following guide covers custom instrumentation instead. Avoid applying both adapters to the same handler.

The bundled [shop client](../examples/shop/shop.tsx), [server](../examples/shop/server.ts) and [launcher](../main.ts) are complete examples. The adapters are development-only TypeScript modules. They require a modern browser, Node 24 and an Express 5 app. No extra instrumentation package or account is needed.

1. Work in a local development branch. Copy packages/sdk into a lens/sdk folder in the target root and packages/core/model.ts into lens/core/model.ts to preserve the type import. The model imports Zod 4, so install zod@4 in that project if it isn't already available. Keep the server module out of browser imports. Run TypeScript server code with a compatible bundler or tsx.
2. Add the wrappers below, adjusting paths and symbol IDs. Analyze the final tree from the CodeLens root. For example run npm run analyze -- "D:\Projects\my-app" http://127.0.0.1:5173 lens. The last argument excludes the copied SDK folder. The CLI prints a private JSON path. Use its absolute path as LENS_CONFIG in the target server's shell. Keep the JSON out of client source, public folders and version control.
3. Start Studio with npm run dev after building. Run the trusted application yourself. Serve frontend and API at one loopback origin, or proxy both /api and /lens-config from Vite to the local Express server. Bind both to 127.0.0.1. Use exactly the registered browser origin. Disable public access, arbitrary hostnames and cross-origin reads. Never expose the config endpoint or wrappers in production.
4. Perform the action, then check Live trace. Hover symbols in the explorer for their IDs. Paths use forward slashes and IDs are case sensitive. Reanalyze after edits and restart the target with the new config. Invalid or stale IDs can cause a whole batch to be discarded.

## Express development server

This example assumes server.ts at the project root, app already initialized, and a literal endpoint. The development server must enforce your loopback Host and Origin policy before these handlers. For Vite proxying with changeOrigin enabled, allow the backend host and the actual frontend origin as shown.

```ts
import fs from 'node:fs'
import { backend } from './lens/sdk/server'

const config = JSON.parse(fs.readFileSync(process.env.LENS_CONFIG!, 'utf8'))
const lens = backend(config, { 'GET /api/items': 'server.ts#GET /api/items' })
app.use((req, res, next) => {
  if (req.headers.host !== '127.0.0.1:3000' ||
      (req.headers.origin && req.headers.origin !== 'http://127.0.0.1:5173')) {
    res.sendStatus(403)
    return
  }
  next()
})
app.get('/lens-config', (_, res) => {
  res.set('Cache-Control', 'no-store').json(config)
})
app.use(lens.middleware)
function listItems() { return ['notebook'] }
app.get('/api/items', (_, res) => {
  const items = lens.run('server.ts#listItems', listItems)
  lens.output('count', items.length)
  res.json(items)
})
app.use(lens.errors)
```

## React development entry

For a root App.tsx initialize the client before rendering. If you use top-level await, compile for ESNext. Pass the child context through async work. No browser-global active interaction is used.

```tsx
import { browser } from './lens/sdk/browser'
const config = await (await fetch('/lens-config')).json()
const action = browser(config, ['/api/items'])
export function App() {
  function load() {
    return action('App.tsx#App#load', async ctx => {
      const response = await ctx.request('App.tsx#App#load', '/api/items')
      return response.json()
    })
  }
  return <button onClick={load}>Load items</button>
}
```

For a nested service use ctx.run(symbolId, child => service(child)) and call child.request inside the service. Call the original function inside a closure to preserve its receiver and arguments. Native Promise identity and thrown exceptions are retained. Use explicit error boundaries in your application. The SDK observes errors crossing its own wrappers only.

Only allow same-origin paths you control that do not redirect. Custom trace headers may follow redirects. The request helper supports string paths and RequestInit. Raw fetch, external URLs, no-cors calls and unmatched paths have no propagation. The SDK observes completed sync or native Promise calls, not generators, arbitrary thenables or unhandled errors outside wrappers. The two optional integer output keys are count and total (displayed as rupees). Never repurpose either for identifiers or private values. Config contains a write-only ingestion credential scoped to one snapshot. Any script on the target development origin can access it. Use only on a trusted app.

