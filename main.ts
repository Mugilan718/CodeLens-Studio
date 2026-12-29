import fs from "node:fs";
import path from "node:path";
import express from "express";
import { build, createServer } from "vite";
import { routes } from "./examples/unwrapped/routes";
import { routes as dispatchRoutes } from "./tests/fixtures/dispatch/routes";
import { codeLensExpress } from "./packages/sdk/express";
import { pathToFileURL } from "node:url";
import { Store } from "./packages/core/store";
import { api } from "./packages/core/api";
import { analyze } from "./packages/core/analyze";
import { store } from "./examples/shop/server";
import { price as base } from "./examples/shop/A/price";
import { price as updated } from "./examples/shop/B/price";
const host = "127.0.0.1",
  port = Number(process.env.LENS_PORT || 4710),
  collector = "http://" + host + ":" + port;
const dir = process.env.LENS_DATA || ".data";
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new Store(path.join(dir, "studio.sqlite"));
function register(
  folder: string,
  url: string,
  version: string,
  exclude: string[] = [],
  name?: string,
) {
  const root = fs.realpathSync(folder);
  if (
    url &&
    (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url) ||
      new URL(url).origin !== url)
  )
    throw Error("Use a loopback origin with port and no trailing slash");
  const graph = analyze(root, exclude);
  const config = {
    collector,
    ...db.save(root, name || path.basename(root), graph, url, version),
  };
  const file = path.join(dir, config.snapshot + ".json");
  fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
  fs.writeFileSync(
    file + ".plan",
    JSON.stringify({ url, root, plan: { ...graph, files: {}, gaps: [] } }),
    { mode: 0o600 },
  );
  console.log(
    version,
    root,
    graph.nodes.length,
    "nodes,",
    graph.edges.length,
    "links,",
    graph.gaps.length,
    "analysis notes. Private SDK config:",
    path.resolve(file),
  );
  return config;
}
async function main() {
  const [, , command, folder, url, ...exclude] = process.argv;
  if (command === "analyze") {
    if (!folder)
      throw Error(
        "npm run analyze -- <folder> [http://127.0.0.1:5173] [excluded folders...]",
      );
    register(folder, url || "", new Date().toISOString().slice(0, 16), exclude);
    console.log(
      "Run npm run dev after build. For automatic React tracing set LENS_CONFIG to the JSON path above and add codeLens() from " +
        pathToFileURL(path.resolve("dist/vite.mjs")).href +
        " first in your Vite plugins. See docs/automatic.md.",
    );
    db.db.close();
    return;
  }
  if (command === "demo") {
    const root = "examples/shop";
    const originalMode = process.env.NODE_ENV;
    await build({
      root,
      configFile: false,
      envFile: false,
      build: { target: "esnext" },
      logLevel: "warn",
    });
    if (originalMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalMode;
    register("examples/counter", "", "Static sample", [], "Counter · sample");
    const { codeLens } = await import(
      pathToFileURL(path.resolve("dist/vite.mjs")).href
    );
    for (const [folder, offset, name, sampleRoutes, endpoint, paths] of [
      [
        "examples/unwrapped",
        3,
        "Parcel desk · sample",
        routes,
        "/api/parcels",
        ["/api/parcels", "/public"],
      ],
      [
        "tests/fixtures/dispatch",
        4,
        "Dispatch Board · sample",
        dispatchRoutes,
        "/api/dispatch",
        ["/api/dispatch"],
      ],
    ] as const) {
      const sample = path.resolve(folder),
        origin = "http://" + host + ":" + (port + offset);
      const automatic = register(sample, origin, "Automatic", [], name);
      const configFile = path.resolve(dir, automatic.snapshot + ".json");
      const lens = codeLensExpress(configFile);
      const parcel = express();
      parcel.use(lens.middleware, sampleRoutes(), lens.errors);
      const vite = await createServer({
        root: sample,
        configFile: false,
        envFile: false,
        server: {
          host,
          port: port + offset,
          strictPort: true,
          cors: false,
          fs: { strict: true, allow: [sample, path.resolve("node_modules")] },
        },
        plugins: [
          codeLens({ configFile, endpoints: [endpoint] }),
          {
            name: "codelens-sample-api",
            configureServer(server) {
              server.middlewares.use((req, res, next) => {
                if (
                  req.headers.host !== new URL(origin).host ||
                  (req.headers.origin && req.headers.origin !== origin)
                ) {
                  res.statusCode = 403;
                  res.end();
                  return;
                }
                res.setHeader("X-Frame-Options", "DENY");
                if (paths.some((route) => route === req.url?.split("?")[0]))
                  parcel(req, res);
                else next();
              });
            },
          },
        ],
      });
      await vite.listen();
      console.log(name, origin);
    }
    for (const [version, price, skip, n] of [
      ["A", base, "B", 1],
      ["B", updated, "A", 2],
    ] as const) {
      const url = "http://" + host + ":" + (port + n);
      const config = register(
        root,
        url,
        version,
        [skip],
        "Field Supply · sample",
      );
      const app = express();
      app.use((req, res, next) => {
        if (
          req.headers.host !== host + ":" + (port + n) ||
          (req.headers.origin && req.headers.origin !== url)
        )
          return res.sendStatus(403);
        res.set({
          "X-Frame-Options": "DENY",
          "Cross-Origin-Resource-Policy": "same-origin",
          "Cache-Control": "no-store",
        });
        next();
      });
      app.get("/lens-config", (_, res) => res.json(config));
      app.use(store(config, price), express.static(root + "/dist"));
      app.listen(port + n, host, () => console.log("Shop", version, url));
    }
  }
  api(db, port).listen(port, host, () => console.log("Studio", collector));
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
